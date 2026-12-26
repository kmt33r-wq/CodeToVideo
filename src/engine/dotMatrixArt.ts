import type { AnimationConfig, PaletteConfig, TemplateId } from '../types/studio';
import { hexToRgb, mixColor, rgba, shadeColor } from './math';

/**
 * High-Precision Photorealistic Dot-Matrix Botanical Engine.
 *
 * Pipeline:
 * 1. Paints a richly shaded, 3D-foreshortened botanical scene into an offscreen
 *    720x820 high-detail canvas (varied angles, contact shadows, hollow cupped
 *    tulips, layered roses with luminous silk swirl tendrils, diagonal woven
 *    kraft cones, translucent pleated organza & glossy cellophane wraps,
 *    cratered full moon, gift tags, notched satin bows, crystal vases).
 * 2. Quantizes the shaded scene into a crisp LED dot-matrix / CRT halftone
 *    bead lattice with subtle horizontal scanline rhythm.
 * 3. Animates the lattice with the signature spiral swirl-in convergence
 *    (0–3.6s), diagonal specular shine sweep, gentle living sway, wispy
 *    palette-matched smoke/nebula ribbons, diagonal volumetric light rays,
 *    4-point cross-star sparkles, drifting fallen petals, dual-pass bloom,
 *    continuous full-frame falling golden dust (y = 0..1280), and bottom
 *    live-typing ASCII source code scroll (ART = 820).
 */

const REF_W = 720;
const REF_ART = 820;
const REF_H = 1280;

type Rng = () => number;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
}

function createRng(seed: number): Rng {
  let state = (seed >>> 0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rand(rng: Rng, a: number, b: number): number {
  return a + (b - a) * rng();
}

/* ─────────────────────────── ATMOSPHERE CONFIG ─────────────────────────── */

interface AtmosphereSpec {
  dotPitch: number; // 3 for fine photographic detail, 4 for punchy LED bead matrix
  dotGain: number; // Brightness multiplier on sampled beads
  scanlineDepth: number; // 0..1 row contrast
  smokeColor: string;
  smokeIntensity: number;
  smokeMode: 'none' | 'swirl' | 'sides' | 'rays';
  rayColor: string;
  rayIntensity: number;
  sparkleColor: string;
  sparkleCount: number;
  petalColor: string;
  petalShadow: string;
  petalCount: number;
  petalStyle: 'round' | 'tulip' | 'daisy' | 'sakura' | 'none';
  dustColor: string;
  dustAlpha: number;
  starCount: number;
  bgTint: string;
}

function getAtmosphere(template: TemplateId, p: PaletteConfig): AtmosphereSpec {
  switch (template) {
    case 'sunflower':
      return {
        dotPitch: 3,
        dotGain: 1.16,
        scanlineDepth: 0.42,
        smokeColor: mixColor(p.primary, '#c97b22', 0.45),
        smokeIntensity: 0.72,
        smokeMode: 'swirl',
        rayColor: p.accent,
        rayIntensity: 0.14,
        sparkleColor: '#fff0c4',
        sparkleCount: 16,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.35),
        petalCount: 0,
        petalStyle: 'none',
        dustColor: '#ffd47e',
        dustAlpha: 0.78,
        starCount: 120,
        bgTint: '#040302',
      };
    case 'lavender-bouquet':
      return {
        dotPitch: 3,
        dotGain: 1.18,
        scanlineDepth: 0.42,
        smokeColor: mixColor(p.primary, '#5b6cf2', 0.45),
        smokeIntensity: 0.65,
        smokeMode: 'swirl',
        rayColor: p.secondary,
        rayIntensity: 0.08,
        sparkleColor: '#dce6ff',
        sparkleCount: 28,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.3),
        petalCount: 8,
        petalStyle: 'round',
        dustColor: '#c9c6ff',
        dustAlpha: 0.72,
        starCount: 140,
        bgTint: '#03030a',
      };
    case 'daisy-bouquet':
      return {
        dotPitch: 3,
        dotGain: 1.14,
        scanlineDepth: 0.44,
        smokeColor: '#3a342a',
        smokeIntensity: 0.12,
        smokeMode: 'none',
        rayColor: '#ffe8bd',
        rayIntensity: 0.05,
        sparkleColor: '#fff6e0',
        sparkleCount: 18,
        petalColor: '#f6f2ea',
        petalShadow: '#a6a49d',
        petalCount: 12,
        petalStyle: 'daisy',
        dustColor: '#ffe2ad',
        dustAlpha: 0.68,
        starCount: 90,
        bgTint: '#020202',
      };
    case 'lily-bouquet':
      return {
        dotPitch: 4,
        dotGain: 1.32,
        scanlineDepth: 0.52,
        smokeColor: mixColor(p.primary, '#c86c92', 0.5),
        smokeIntensity: 0.78,
        smokeMode: 'sides',
        rayColor: p.accent,
        rayIntensity: 0.08,
        sparkleColor: '#e9f6ff',
        sparkleCount: 30,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.35),
        petalCount: 0,
        petalStyle: 'none',
        dustColor: '#ffc8dd',
        dustAlpha: 0.76,
        starCount: 120,
        bgTint: '#040205',
      };
    case 'sakura-branch':
      return {
        dotPitch: 3,
        dotGain: 1.18,
        scanlineDepth: 0.44,
        smokeColor: mixColor(p.secondary, '#94747e', 0.5),
        smokeIntensity: 0.28,
        smokeMode: 'sides',
        rayColor: '#e8d8df',
        rayIntensity: 0.07,
        sparkleColor: '#fff0f4',
        sparkleCount: 22,
        petalColor: mixColor(p.secondary, '#ffdce6', 0.5),
        petalShadow: shadeColor(p.primary, -0.32),
        petalCount: 18,
        petalStyle: 'sakura',
        dustColor: '#ffcf9e',
        dustAlpha: 0.75,
        starCount: 140,
        bgTint: '#020204',
      };
    case 'tulip':
      return {
        dotPitch: 4,
        dotGain: 1.24,
        scanlineDepth: 0.46,
        smokeColor: mixColor(p.wrap, '#6d472c', 0.4),
        smokeIntensity: 0.24,
        smokeMode: 'rays',
        rayColor: '#ffd4a0',
        rayIntensity: 0.36,
        sparkleColor: '#ffecd1',
        sparkleCount: 12,
        petalColor: mixColor(p.secondary, '#ff9aa8', 0.35),
        petalShadow: shadeColor(p.primary, -0.38),
        petalCount: 20,
        petalStyle: 'tulip',
        dustColor: '#ffd294',
        dustAlpha: 0.74,
        starCount: 80,
        bgTint: '#070403',
      };
    case 'rose':
      return {
        dotPitch: 3,
        dotGain: 1.28,
        scanlineDepth: 0.46,
        smokeColor: mixColor(p.primary, '#7c1a36', 0.45),
        smokeIntensity: 0.38,
        smokeMode: 'swirl',
        rayColor: p.accent,
        rayIntensity: 0.06,
        sparkleColor: '#ffe9f2',
        sparkleCount: 26,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.45),
        petalCount: 7,
        petalStyle: 'round',
        dustColor: '#ffbcd4',
        dustAlpha: 0.74,
        starCount: 110,
        bgTint: '#030103',
      };
    case 'orchid-vase':
      return {
        dotPitch: 3,
        dotGain: 1.22,
        scanlineDepth: 0.44,
        smokeColor: mixColor(p.primary, '#6b4d82', 0.45),
        smokeIntensity: 0.42,
        smokeMode: 'swirl',
        rayColor: p.accent,
        rayIntensity: 0.14,
        sparkleColor: '#f3e8ff',
        sparkleCount: 24,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.35),
        petalCount: 6,
        petalStyle: 'round',
        dustColor: '#f5d9ff',
        dustAlpha: 0.72,
        starCount: 130,
        bgTint: '#03040a',
      };
    case 'peony-vase':
      return {
        dotPitch: 3,
        dotGain: 1.2,
        scanlineDepth: 0.43,
        smokeColor: mixColor(p.wrap, '#6d4b3a', 0.4),
        smokeIntensity: 0.34,
        smokeMode: 'rays',
        rayColor: '#ffe3bd',
        rayIntensity: 0.28,
        sparkleColor: '#fff2e6',
        sparkleCount: 18,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.35),
        petalCount: 14,
        petalStyle: 'sakura',
        dustColor: '#ffd9aa',
        dustAlpha: 0.76,
        starCount: 100,
        bgTint: '#050303',
      };
    case 'lotus-pond':
      return {
        dotPitch: 3,
        dotGain: 1.24,
        scanlineDepth: 0.44,
        smokeColor: mixColor(p.leaf, '#1e6e68', 0.45),
        smokeIntensity: 0.56,
        smokeMode: 'swirl',
        rayColor: '#d0fff4',
        rayIntensity: 0.14,
        sparkleColor: '#e8fffb',
        sparkleCount: 28,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.32),
        petalCount: 9,
        petalStyle: 'round',
        dustColor: '#ffe4a8',
        dustAlpha: 0.8,
        starCount: 150,
        bgTint: '#020608',
      };
    case 'nebula-rose':
      return {
        dotPitch: 3,
        dotGain: 1.28,
        scanlineDepth: 0.46,
        smokeColor: mixColor(p.primary, '#8f293c', 0.45),
        smokeIntensity: 0.48,
        smokeMode: 'rays',
        rayColor: '#ffd69a',
        rayIntensity: 0.26,
        sparkleColor: '#fff1cc',
        sparkleCount: 30,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.45),
        petalCount: 8,
        petalStyle: 'round',
        dustColor: '#ffd68a',
        dustAlpha: 0.84,
        starCount: 160,
        bgTint: '#040202',
      };
    case 'heart':
      return {
        dotPitch: 3,
        dotGain: 1.24,
        scanlineDepth: 0.45,
        smokeColor: mixColor(p.primary, '#901a38', 0.45),
        smokeIntensity: 0.48,
        smokeMode: 'swirl',
        rayColor: p.accent,
        rayIntensity: 0.16,
        sparkleColor: '#ffeaf0',
        sparkleCount: 28,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.4),
        petalCount: 16,
        petalStyle: 'round',
        dustColor: '#ffcbd8',
        dustAlpha: 0.78,
        starCount: 140,
        bgTint: '#050204',
      };
    case 'lantern':
      return {
        dotPitch: 3,
        dotGain: 1.28,
        scanlineDepth: 0.44,
        smokeColor: mixColor(p.primary, '#b8761c', 0.45),
        smokeIntensity: 0.45,
        smokeMode: 'swirl',
        rayColor: '#ffe29c',
        rayIntensity: 0.22,
        sparkleColor: '#fff6cc',
        sparkleCount: 32,
        petalColor: '#ffd97d',
        petalShadow: '#b56e1b',
        petalCount: 0,
        petalStyle: 'none',
        dustColor: '#ffdf88',
        dustAlpha: 0.86,
        starCount: 220,
        bgTint: '#02040a',
      };
    case 'butterfly':
    default:
      return {
        dotPitch: 3,
        dotGain: 1.26,
        scanlineDepth: 0.44,
        smokeColor: mixColor(p.primary, '#5b42b8', 0.45),
        smokeIntensity: 0.56,
        smokeMode: 'swirl',
        rayColor: p.accent,
        rayIntensity: 0.12,
        sparkleColor: '#f2e8ff',
        sparkleCount: 32,
        petalColor: p.secondary,
        petalShadow: shadeColor(p.primary, -0.35),
        petalCount: 12,
        petalStyle: 'sakura',
        dustColor: '#e4c8ff',
        dustAlpha: 0.82,
        starCount: 200,
        bgTint: '#03020a',
      };
  }
}

/* ─────────────────────────── SHARED BOTANICAL PAINTERS ─────────────────────────── */

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  wid: number,
  angle: number,
  baseColor: string,
  highlightColor?: string,
  serrated = false
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (serrated) {
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const w = Math.sin(t * Math.PI) * wid * (i % 2 === 0 ? 1.06 : 0.82);
      ctx.lineTo(len * t, -w);
    }
    ctx.lineTo(len * 1.04, 0);
    for (let i = steps; i >= 1; i--) {
      const t = i / steps;
      const w = Math.sin(t * Math.PI) * wid * (i % 2 === 0 ? 1.06 : 0.82);
      ctx.lineTo(len * t, w);
    }
  } else {
    ctx.bezierCurveTo(len * 0.26, -wid * 1.05, len * 0.72, -wid * 0.88, len, 0);
    ctx.bezierCurveTo(len * 0.72, wid * 0.88, len * 0.26, wid * 1.05, 0, 0);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -wid, len, wid);
  grad.addColorStop(0, shadeColor(baseColor, -0.45));
  grad.addColorStop(0.45, baseColor);
  grad.addColorStop(0.85, highlightColor ?? shadeColor(baseColor, 0.26));
  grad.addColorStop(1, shadeColor(baseColor, -0.25));
  ctx.fillStyle = grad;
  ctx.fill();

  // Midrib vein & subtle side veins
  ctx.strokeStyle = rgba(shadeColor(baseColor, 0.42), 0.55);
  ctx.lineWidth = Math.max(1, wid * 0.08);
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.lineTo(len * 0.92, 0);
  ctx.stroke();

  ctx.strokeStyle = rgba(shadeColor(baseColor, 0.35), 0.28);
  ctx.lineWidth = Math.max(0.7, wid * 0.04);
  for (let i = 1; i <= 4; i++) {
    const t = i / 5.4;
    const vx = len * t;
    const vw = Math.sin(t * Math.PI) * wid * 0.72;
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + len * 0.09, -vw);
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + len * 0.09, vw);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBabysBreath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  angle: number,
  rng: Rng,
  tint = '#fff8f2',
  stemColor = '#567844'
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const count = 4 + Math.floor(rng() * 3);
  ctx.strokeStyle = rgba(stemColor, 0.85);
  ctx.lineWidth = 1.4 * scale;
  for (let i = 0; i < count; i++) {
    const bx = rand(rng, -24, 24) * scale;
    const by = -rand(rng, 20, 56) * scale;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(bx * 0.35, by * 0.55, bx, by);
    ctx.stroke();

    const r = rand(rng, 4.2, 6.8) * scale;
    const g = ctx.createRadialGradient(bx - r * 0.25, by - r * 0.25, 0.5, bx, by, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, tint);
    g.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp 4-floret tiny bud dots
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rng();
      const fx = bx + Math.cos(a) * r * 0.55;
      const fy = by + Math.sin(a) * r * 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(fx, fy, 1.5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRealisticSatinBow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  ribbonColor: string,
  options?: { notch?: boolean; tailLen?: number; tailSpread?: number; opacity?: number }
) {
  const notch = options?.notch ?? true;
  const tailLen = (options?.tailLen ?? 128) * scale;
  const tailSpread = (options?.tailSpread ?? 62) * scale;
  const op = options?.opacity ?? 1;

  const dark = shadeColor(ribbonColor, -0.45);
  const mid = ribbonColor;
  const hi = shadeColor(ribbonColor, 0.42);
  const spec = mixColor(ribbonColor, '#ffffff', 0.65);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = op;

  // Flowing curved tails with optional notched ribbon swallowtail
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.beginPath();
    const xEnd = side * tailSpread;
    const xInner = side * (tailSpread - 24 * scale);
    ctx.moveTo(side * 4 * scale, 6 * scale);
    ctx.bezierCurveTo(
      side * 16 * scale,
      tailLen * 0.34,
      side * (tailSpread * 0.72),
      tailLen * 0.68,
      xEnd,
      tailLen
    );
    if (notch) {
      ctx.lineTo(side * (tailSpread - 13 * scale), tailLen - 16 * scale);
    }
    ctx.lineTo(xInner, tailLen - 4 * scale);
    ctx.bezierCurveTo(
      side * (tailSpread * 0.38),
      tailLen * 0.56,
      side * 10 * scale,
      tailLen * 0.3,
      side * 2 * scale,
      10 * scale
    );
    ctx.closePath();

    const tg = ctx.createLinearGradient(0, 0, xEnd, tailLen);
    tg.addColorStop(0, dark);
    tg.addColorStop(0.28, hi);
    tg.addColorStop(0.55, mid);
    tg.addColorStop(0.85, shadeColor(mid, -0.18));
    tg.addColorStop(1, dark);
    ctx.fillStyle = tg;
    ctx.fill();

    // Satin edge highlight
    ctx.strokeStyle = rgba(spec, 0.42);
    ctx.lineWidth = Math.max(1, 1.4 * scale);
    ctx.stroke();

    // Inner crease sheen
    ctx.strokeStyle = rgba(spec, 0.28);
    ctx.lineWidth = Math.max(1, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(side * 5 * scale, 12 * scale);
    ctx.quadraticCurveTo(
      side * tailSpread * 0.42,
      tailLen * 0.5,
      side * (tailSpread - 11 * scale),
      tailLen - 18 * scale
    );
    ctx.stroke();
    ctx.restore();
  }

  // Sculpted teardrop loops (back darker inside, front satin fold)
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.rotate(side * -0.14);

    // Loop back cavity shadow
    ctx.beginPath();
    ctx.moveTo(0, -4 * scale);
    ctx.bezierCurveTo(
      side * 42 * scale,
      -54 * scale,
      side * 108 * scale,
      -42 * scale,
      side * 96 * scale,
      8 * scale
    );
    ctx.bezierCurveTo(
      side * 86 * scale,
      36 * scale,
      side * 34 * scale,
      28 * scale,
      0,
      8 * scale
    );
    ctx.closePath();

    const lg = ctx.createLinearGradient(0, -44 * scale, side * 98 * scale, 26 * scale);
    lg.addColorStop(0, dark);
    lg.addColorStop(0.32, mid);
    lg.addColorStop(0.56, spec);
    lg.addColorStop(0.76, hi);
    lg.addColorStop(1, dark);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = rgba(spec, 0.35);
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    // Horizontal silk pleat shadows converging into knot
    for (let k = -1; k <= 1; k++) {
      ctx.strokeStyle = k === 0 ? rgba(spec, 0.45) : rgba(dark, 0.42);
      ctx.lineWidth = (k === 0 ? 2.4 : 1.5) * scale;
      ctx.beginPath();
      ctx.moveTo(side * 4 * scale, (2 + k * 4) * scale);
      ctx.quadraticCurveTo(
        side * 46 * scale,
        (-10 + k * 14) * scale,
        side * 84 * scale,
        (k * 16) * scale
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pinched center knot
  ctx.beginPath();
  ctx.roundRect(-15 * scale, -14 * scale, 30 * scale, 28 * scale, 9 * scale);
  const kg = ctx.createRadialGradient(-4 * scale, -6 * scale, 2, 0, 0, 20 * scale);
  kg.addColorStop(0, spec);
  kg.addColorStop(0.45, hi);
  kg.addColorStop(0.85, mid);
  kg.addColorStop(1, dark);
  ctx.fillStyle = kg;
  ctx.fill();
  ctx.strokeStyle = rgba(dark, 0.55);
  ctx.lineWidth = 1.2 * scale;
  ctx.stroke();

  // Horizontal fold creases on knot
  ctx.strokeStyle = rgba(dark, 0.35);
  ctx.lineWidth = 1.1 * scale;
  ctx.beginPath();
  ctx.moveTo(-13 * scale, -3 * scale);
  ctx.quadraticCurveTo(0, -1 * scale, 13 * scale, -4 * scale);
  ctx.moveTo(-12 * scale, 5 * scale);
  ctx.quadraticCurveTo(0, 7 * scale, 12 * scale, 4 * scale);
  ctx.stroke();

  ctx.restore();
}

/* ─────────────────────────── INDIVIDUAL FLOWER PAINTERS ─────────────────────────── */

/** Multi-angle photorealistic Sunflower matching ref img 1 */
function drawRealisticSunflower(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  yaw: number, // -1..1 horizontal tilt foreshortening
  pitch: number, // -1..1 vertical tilt foreshortening
  rot: number,
  primary: string,
  secondary: string,
  accent: string,
  rng: Rng,
  dim = 1
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const sx = 1 - Math.abs(yaw) * 0.42;
  const sy = 1 - Math.abs(pitch) * 0.42;
  ctx.scale(sx, sy);

  // Subtle dark ambient halo behind bloom so stacked flowers separate clearly
  const backShadow = ctx.createRadialGradient(0, 0, radius * 0.32, 0, 0, radius * 1.18);
  backShadow.addColorStop(0, rgba('#0c0602', 0.65));
  backShadow.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = backShadow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.18, 0, Math.PI * 2);
  ctx.fill();

  const rings = [
    { count: 22, len: 1.02, wid: 0.145, offset: 0, shade: -0.22 },
    { count: 20, len: 0.96, wid: 0.132, offset: Math.PI / 20, shade: 0.08 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const a = (i / ring.count) * Math.PI * 2 + ring.offset + rand(rng, -0.04, 0.04);
      const pLen = radius * ring.len * rand(rng, 0.9, 1.08);
      const pWid = radius * ring.wid * rand(rng, 0.88, 1.1);
      // Directional top-left sunlit modulation
      const sun = 0.72 + 0.28 * Math.cos(a + Math.PI * 0.68);
      const cBase = shadeColor(primary, ring.shade - (1 - dim) * 0.38);
      const cTip = shadeColor(mixColor(secondary, accent, sun * 0.45), ring.shade * 0.5);

      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(radius * 0.24, 0);
      ctx.quadraticCurveTo(pLen * 0.52, -pWid * 1.18, pLen, 0);
      ctx.quadraticCurveTo(pLen * 0.52, pWid * 1.18, radius * 0.24, 0);
      ctx.closePath();

      const pg = ctx.createLinearGradient(radius * 0.24, 0, pLen, 0);
      pg.addColorStop(0, shadeColor('#8f3d08', -(1 - dim) * 0.3));
      pg.addColorStop(0.28, cBase);
      pg.addColorStop(0.75, cTip);
      pg.addColorStop(1, mixColor(accent, cTip, 0.55));
      ctx.fillStyle = pg;
      ctx.fill();

      // Subtle petal mid-crease
      ctx.strokeStyle = rgba(shadeColor(cBase, -0.35), 0.35);
      ctx.lineWidth = Math.max(0.6, radius * 0.018);
      ctx.beginPath();
      ctx.moveTo(radius * 0.3, 0);
      ctx.lineTo(pLen * 0.82, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Deep espresso domed seed disk with golden collar rim
  const diskR = radius * 0.44;
  const collar = ctx.createRadialGradient(0, 0, diskR * 0.72, 0, 0, diskR * 1.15);
  collar.addColorStop(0, rgba('#1b0b04', 0.98));
  collar.addColorStop(0.66, rgba('#4e2408', 0.95));
  collar.addColorStop(0.84, rgba(primary, 0.88));
  collar.addColorStop(1, rgba(primary, 0));
  ctx.fillStyle = collar;
  ctx.beginPath();
  ctx.arc(0, 0, diskR * 1.15, 0, Math.PI * 2);
  ctx.fill();

  const dg = ctx.createRadialGradient(-diskR * 0.2, -diskR * 0.22, diskR * 0.05, 0, 0, diskR);
  dg.addColorStop(0, shadeColor('#472009', -(1 - dim) * 0.3));
  dg.addColorStop(0.55, '#251005');
  dg.addColorStop(0.92, '#140803');
  dg.addColorStop(1, '#3a1a07');
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.arc(0, 0, diskR, 0, Math.PI * 2);
  ctx.fill();

  // Golden-angle Fibonacci seed stipples
  const golden = Math.PI * (3 - Math.sqrt(5));
  const seedCount = Math.round(radius * 2.8);
  for (let i = 0; i < seedCount; i++) {
    const t = Math.sqrt(i / seedCount);
    const sr = t * diskR * 0.94;
    const sa = i * golden;
    const sxp = Math.cos(sa) * sr;
    const syp = Math.sin(sa) * sr;
    const isOuter = t > 0.74;
    ctx.fillStyle = isOuter
      ? rgba(mixColor('#b86814', accent, 0.35), 0.72 * dim)
      : rgba('#6e3a12', (0.35 + (1 - t) * 0.35) * dim);
    ctx.beginPath();
    ctx.arc(sxp, syp, Math.max(0.8, radius * (isOuter ? 0.025 : 0.018)), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Multi-angle photorealistic White Daisy matching ref img 3 */
function drawRealisticDaisy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  yaw: number,
  pitch: number,
  rot: number,
  petalBase: string,
  centerGold: string,
  rng: Rng,
  dim = 1
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const sx = 1 - Math.abs(yaw) * 0.44;
  const sy = 1 - Math.abs(pitch) * 0.42;
  ctx.scale(sx, sy);

  // Soft contact shadow separating overlapping daisies
  const sh = ctx.createRadialGradient(2, 4, radius * 0.2, 0, 0, radius * 1.1);
  sh.addColorStop(0, rgba('#070709', 0.65));
  sh.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.1, 0, Math.PI * 2);
  ctx.fill();

  const whiteHi = mixColor(petalBase, '#ffffff', 0.62);
  const greyMid = mixColor(petalBase, '#aba7a0', 0.46);
  const greyShade = mixColor(petalBase, '#57585d', 0.6);

  const layers = [
    { count: 16, len: 1.0, wid: 0.175, off: 0, shade: -0.14 },
    { count: 14, len: 0.94, wid: 0.16, off: Math.PI / 14, shade: 0.08 },
  ];

  for (const lay of layers) {
    for (let i = 0; i < lay.count; i++) {
      const a = (i / lay.count) * Math.PI * 2 + lay.off + rand(rng, -0.05, 0.05);
      const len = radius * lay.len * rand(rng, 0.88, 1.07);
      const wid = radius * lay.wid * rand(rng, 0.86, 1.12);
      const lit = 0.55 + 0.45 * Math.cos(a + Math.PI * 0.72);
      const cHi = shadeColor(lit > 0.5 ? whiteHi : greyMid, lay.shade - (1 - dim) * 0.34);

      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(radius * 0.18, 0);
      ctx.bezierCurveTo(len * 0.38, -wid * 1.06, len * 0.88, -wid * 0.95, len, -wid * 0.16);
      ctx.quadraticCurveTo(len * 1.06, 0, len, wid * 0.16);
      ctx.bezierCurveTo(len * 0.88, wid * 0.95, len * 0.38, wid * 1.06, radius * 0.18, 0);
      ctx.closePath();

      const pg = ctx.createLinearGradient(radius * 0.18, 0, len, 0);
      pg.addColorStop(0, shadeColor(greyShade, -(1 - dim) * 0.25));
      pg.addColorStop(0.28, mixColor(greyMid, cHi, 0.6));
      pg.addColorStop(0.84, cHi);
      pg.addColorStop(1, mixColor(cHi, greyMid, 0.22));
      ctx.fillStyle = pg;
      ctx.fill();

      ctx.strokeStyle = rgba(greyShade, 0.32);
      ctx.lineWidth = Math.max(0.6, radius * 0.014);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Golden-amber textured daisy center button
  const cr = radius * 0.29;
  const cg = ctx.createRadialGradient(-cr * 0.24, -cr * 0.24, 1, 0, 0, cr);
  cg.addColorStop(0, shadeColor('#ffe169', -(1 - dim) * 0.25));
  cg.addColorStop(0.45, shadeColor(centerGold, -(1 - dim) * 0.25));
  cg.addColorStop(0.88, '#9b4a07');
  cg.addColorStop(1, '#582903');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(0, 0, cr, 0, Math.PI * 2);
  ctx.fill();

  const golden = Math.PI * (3 - Math.sqrt(5));
  const dots = Math.round(radius * 1.8);
  for (let i = 0; i < dots; i++) {
    const t = Math.sqrt(i / dots);
    const dr = t * cr * 0.92;
    const da = i * golden;
    ctx.fillStyle = t < 0.55 ? rgba('#fff3a8', 0.62 * dim) : rgba('#7c3603', 0.6 * dim);
    ctx.beginPath();
    ctx.arc(Math.cos(da) * dr, Math.sin(da) * dr, Math.max(0.7, radius * 0.022), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Cupped coral-red tulip with REAL hollow dark opening matching ref img 6 */
function drawCuppedTulip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  primary: string,
  secondary: string,
  accent: string,
  dim = 1
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const w = 44 * size;
  const h = 66 * size;

  const deep = shadeColor(primary, -0.58 - (1 - dim) * 0.2);
  const mid = shadeColor(primary, -(1 - dim) * 0.22);
  const bright = shadeColor(secondary, -(1 - dim) * 0.16);
  const rim = mixColor(accent, '#fff1f3', 0.5);

  // Drop shadow separating stacked tulips
  const sh = ctx.createRadialGradient(0, h * 0.1, w * 0.15, 0, h * 0.05, w * 1.02);
  sh.addColorStop(0, rgba('#0b0204', 0.62));
  sh.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 1.05, h * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark hollow interior cavity at top of cup
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.34, w * 0.44, h * 0.23, 0, 0, Math.PI * 2);
  const cavG = ctx.createLinearGradient(0, -h * 0.54, 0, -h * 0.14);
  cavG.addColorStop(0, '#140307');
  cavG.addColorStop(0.65, '#3b0915');
  cavG.addColorStop(1, deep);
  ctx.fillStyle = cavG;
  ctx.fill();

  // Back outer petal peeking behind the hollow rim
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, -h * 0.24);
  ctx.bezierCurveTo(-w * 0.5, -h * 0.58, -w * 0.15, -h * 0.66, 0, -h * 0.6);
  ctx.bezierCurveTo(w * 0.15, -h * 0.66, w * 0.5, -h * 0.58, w * 0.46, -h * 0.24);
  ctx.closePath();
  const backG = ctx.createLinearGradient(0, -h * 0.64, 0, -h * 0.2);
  backG.addColorStop(0, rim);
  backG.addColorStop(0.26, bright);
  backG.addColorStop(1, deep);
  ctx.fillStyle = backG;
  ctx.fill();

  // Tiny pale inner stamen hint inside dark hollow
  ctx.fillStyle = rgba('#ffdfaa', 0.48 * dim);
  ctx.beginPath();
  ctx.arc(0, -h * 0.36, 3.2 * size, 0, Math.PI * 2);
  ctx.fill();

  // Left and right cupping outer petals curving inward toward top opening
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, h * 0.42);
    ctx.bezierCurveTo(
      side * w * 0.88,
      h * 0.36,
      side * w * 0.84,
      -h * 0.18,
      side * w * 0.34,
      -h * 0.46
    );
    ctx.quadraticCurveTo(side * w * 0.12, -h * 0.5, side * w * 0.08, -h * 0.28);
    ctx.bezierCurveTo(side * w * 0.18, -h * 0.02, side * w * 0.12, h * 0.24, 0, h * 0.42);
    ctx.closePath();

    const g = ctx.createLinearGradient(side * w * 0.8, -h * 0.35, -side * w * 0.08, h * 0.42);
    g.addColorStop(0, rim);
    g.addColorStop(0.22, bright);
    g.addColorStop(0.65, mid);
    g.addColorStop(1, deep);
    ctx.fillStyle = g;
    ctx.fill();

    // Specular satin highlight edge along outer curve
    ctx.strokeStyle = rgba(rim, 0.58 * dim);
    ctx.lineWidth = 1.4 * size;
    ctx.stroke();
  }

  // Front central curved belly petal wrapping softly in front of cup
  ctx.beginPath();
  ctx.moveTo(0, h * 0.44);
  ctx.bezierCurveTo(-w * 0.62, h * 0.36, -w * 0.62, -h * 0.14, -w * 0.22, -h * 0.36);
  // Subtle rounded rim lip revealing dark hollow cup behind
  ctx.quadraticCurveTo(0, -h * 0.22, w * 0.22, -h * 0.36);
  ctx.bezierCurveTo(w * 0.62, -h * 0.14, w * 0.62, h * 0.36, 0, h * 0.44);
  ctx.closePath();

  const fg = ctx.createRadialGradient(-w * 0.16, -h * 0.04, w * 0.04, 0, h * 0.12, h * 0.58);
  fg.addColorStop(0, mixColor(rim, bright, 0.32));
  fg.addColorStop(0.32, bright);
  fg.addColorStop(0.72, mid);
  fg.addColorStop(1, deep);
  ctx.fillStyle = fg;
  ctx.fill();

  // Soft vertical silk veining
  ctx.strokeStyle = rgba(rim, 0.26 * dim);
  ctx.lineWidth = 1 * size;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * w * 0.06, h * 0.4);
    ctx.quadraticCurveTo(i * w * 0.22, h * 0.06, i * w * 0.1, -h * 0.26);
    ctx.stroke();
  }

  // Crisp bright cupped rim lip highlight
  ctx.strokeStyle = rgba('#fff4f5', 0.62 * dim);
  ctx.lineWidth = 1.6 * size;
  ctx.beginPath();
  ctx.moveTo(-w * 0.24, -h * 0.34);
  ctx.quadraticCurveTo(0, -h * 0.22, w * 0.24, -h * 0.34);
  ctx.stroke();

  ctx.restore();
}

/**
 * Sculptural glowing rose with densely layered crescent petals AND signature
 * hair-thin luminous silk swirl tendrils (ref img 7).
 */
function drawLuminousSwirlRose(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  primary: string,
  secondary: string,
  accent: string,
  rng: Rng,
  options?: { dim?: number; tendrils?: number; warmCore?: boolean }
) {
  const dim = options?.dim ?? 1;
  const tendrils = options?.tendrils ?? 14;
  const warmCore = options?.warmCore ?? true;

  ctx.save();
  ctx.translate(cx, cy);

  const deep = shadeColor(primary, -0.68);
  const darkMid = shadeColor(primary, -0.25);
  const bright = mixColor(secondary, '#ff8eb0', 0.3);
  const rim = mixColor(accent, '#fff5f9', 0.68);

  // Soft ambient inner halo
  const halo = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.25);
  halo.addColorStop(0, rgba(bright, 0.38 * dim));
  halo.addColorStop(0.55, rgba(primary, 0.16 * dim));
  halo.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.25, 0, Math.PI * 2);
  ctx.fill();

  // Concentric overlapping crescent rose petals (outside -> inside spiral)
  const rings = [
    { count: 7, r: 0.96, w: 0.62, bright: 0.78 },
    { count: 7, r: 0.8, w: 0.56, bright: 0.88 },
    { count: 6, r: 0.62, w: 0.48, bright: 0.96 },
    { count: 5, r: 0.44, w: 0.38, bright: 1.04 },
    { count: 5, r: 0.27, w: 0.26, bright: 1.12 },
  ];

  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    const baseRot = ri * 0.72 + rand(rng, -0.1, 0.1);
    for (let i = 0; i < ring.count; i++) {
      const a = baseRot + (i / ring.count) * Math.PI * 2 + rand(rng, -0.12, 0.12);
      const pr = radius * ring.r * rand(rng, 0.92, 1.06);
      const pw = pr * ring.w;

      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, pr * 0.12);
      ctx.bezierCurveTo(-pw * 1.12, -pr * 0.25, -pw * 0.95, -pr * 1.02, -pw * 0.14, -pr * 1.04);
      ctx.quadraticCurveTo(0, -pr * 1.1, pw * 0.2, -pr * 0.98);
      ctx.bezierCurveTo(pw * 1.02, -pr * 0.85, pw * 1.12, -pr * 0.18, 0, pr * 0.12);
      ctx.closePath();

      const pg = ctx.createRadialGradient(0, -pr * 0.68, pr * 0.05, 0, -pr * 0.2, pr * 1.15);
      const lit = clamp01(ring.bright * dim);
      pg.addColorStop(0, rgba(rim, 0.94 * lit));
      pg.addColorStop(0.28, rgba(bright, 0.86 * lit));
      pg.addColorStop(0.66, rgba(darkMid, 0.92 * Math.max(0.28, dim)));
      pg.addColorStop(1, rgba(deep, 0.96));
      ctx.fillStyle = pg;
      ctx.fill();

      // Razor-crisp bright curled outer petal edge
      ctx.strokeStyle = rgba(rim, 0.85 * lit);
      ctx.lineWidth = Math.max(1, radius * 0.022);
      ctx.beginPath();
      ctx.moveTo(-pw * 0.72, -pr * 0.64);
      ctx.bezierCurveTo(-pw * 0.36, -pr * 1.06, pw * 0.36, -pr * 1.04, pw * 0.78, -pr * 0.58);
      ctx.stroke();

      ctx.restore();
    }
  }

  // Intense warm golden-pink inner bud glow (ref img 7)
  if (warmCore) {
    const core = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.34);
    core.addColorStop(0, rgba('#ffeed0', 0.92 * dim));
    core.addColorStop(0.4, rgba('#ff9a7a', 0.55 * dim));
    core.addColorStop(1, rgba(primary, 0));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Inner tight spiral strokes
    ctx.strokeStyle = rgba('#fff4e8', 0.75 * dim);
    ctx.lineWidth = Math.max(1, radius * 0.018);
    ctx.beginPath();
    for (let t = 0; t < Math.PI * 4.4; t += 0.14) {
      const rr = (t / (Math.PI * 4.4)) * radius * 0.24;
      const sx = Math.cos(t) * rr;
      const sy = Math.sin(t) * rr;
      if (t === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }

  // Signature ethereal glowing silk-filament swirl tendrils curling outward!
  for (let i = 0; i < tendrils; i++) {
    const startA = (i / tendrils) * Math.PI * 2 + rand(rng, -0.25, 0.25);
    const startR = radius * rand(rng, 0.52, 0.98);
    const sx = Math.cos(startA) * startR;
    const sy = Math.sin(startA) * startR;
    const dir = rng() > 0.5 ? 1 : -1;
    const reach = radius * rand(rng, 0.42, 0.92);
    const c1a = startA + dir * rand(rng, 0.35, 0.85);
    const c2a = startA + dir * rand(rng, 1.0, 1.75);
    const endA = startA + dir * rand(rng, 1.4, 2.3);

    const strands = 2 + Math.floor(rng() * 3);
    for (let s = 0; s < strands; s++) {
      const spread = (s - (strands - 1) / 2) * radius * 0.055;
      ctx.strokeStyle =
        s === 0
          ? rgba(rim, rand(rng, 0.55, 0.88) * Math.max(0.45, dim))
          : rgba(mixColor(bright, rim, 0.5), rand(rng, 0.22, 0.52) * Math.max(0.4, dim));
      ctx.lineWidth = s === 0 ? Math.max(1.1, radius * 0.017) : Math.max(0.7, radius * 0.009);
      ctx.beginPath();
      ctx.moveTo(sx + spread * 0.4, sy + spread * 0.4);
      ctx.bezierCurveTo(
        Math.cos(c1a) * (startR + reach * 0.5) + spread,
        Math.sin(c1a) * (startR + reach * 0.5) + spread,
        Math.cos(c2a) * (startR + reach * 0.85) - spread * 0.6,
        Math.sin(c2a) * (startR + reach * 0.85) - spread * 0.6,
        Math.cos(endA) * (startR + reach * 0.52),
        Math.sin(endA) * (startR + reach * 0.52)
      );
      ctx.stroke();
    }
  }

  ctx.restore();
}

/** Dramatic Stargazer Lily matching ref img 4 */
function drawStargazerLily(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  primary: string,
  secondary: string,
  accent: string,
  rng: Rng,
  dim = 1
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  const deepMagenta = shadeColor(primary, -0.32);
  const brightPink = mixColor(secondary, '#ff6ea2', 0.48);
  const pearlWhite = mixColor(accent, '#ffffff', 0.72);

  // Soft outer glow
  const glow = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.15);
  glow.addColorStop(0, rgba('#ffffff', 0.28 * dim));
  glow.addColorStop(0.5, rgba(brightPink, 0.2 * dim));
  glow.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // 6 broad pointed lily petals (3 back sepals + 3 front petals)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2 === 0 ? 0.06 : -0.06);
    const len = radius * (i % 2 === 0 ? 1.02 : 0.94);
    const wid = radius * (i % 2 === 0 ? 0.36 : 0.42);
    ctx.save();
    ctx.rotate(a);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.22, -wid * 0.95, len * 0.62, -wid * 1.05, len * 0.85, -wid * 0.38);
    ctx.quadraticCurveTo(len * 0.98, -wid * 0.12, len, 0);
    ctx.quadraticCurveTo(len * 0.98, wid * 0.12, len * 0.85, wid * 0.38);
    ctx.bezierCurveTo(len * 0.62, wid * 1.05, len * 0.22, wid * 0.95, 0, 0);
    ctx.closePath();

    const pg = ctx.createRadialGradient(len * 0.14, 0, 2, len * 0.5, 0, len * 0.85);
    pg.addColorStop(0, '#eef7c8');
    pg.addColorStop(0.16, pearlWhite);
    pg.addColorStop(0.45, brightPink);
    pg.addColorStop(0.84, deepMagenta);
    pg.addColorStop(1, pearlWhite);
    ctx.fillStyle = pg;
    ctx.fill();

    // Wavy pearl-white rim border
    ctx.strokeStyle = rgba('#ffffff', 0.88 * dim);
    ctx.lineWidth = Math.max(2, radius * 0.032);
    ctx.stroke();

    // Pale central vein
    ctx.strokeStyle = rgba('#fffbe8', 0.72 * dim);
    ctx.lineWidth = Math.max(1.2, radius * 0.02);
    ctx.beginPath();
    ctx.moveTo(radius * 0.08, 0);
    ctx.lineTo(len * 0.88, 0);
    ctx.stroke();

    // Crimson stargazer freckles in throat
    for (let s = 0; s < 14; s++) {
      const fr = rand(rng, radius * 0.16, len * 0.64);
      const fw = rand(rng, -wid * 0.42, wid * 0.42);
      ctx.fillStyle = rgba('#5b0a26', 0.75 * dim);
      ctx.beginPath();
      ctx.arc(fr, fw, Math.max(1.4, radius * 0.022), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // Intense white-lime throat glow
  const throat = ctx.createRadialGradient(0, 0, 2, 0, 0, radius * 0.34);
  throat.addColorStop(0, '#ffffff');
  throat.addColorStop(0.45, rgba('#e6f5bd', 0.85));
  throat.addColorStop(1, rgba(brightPink, 0));
  ctx.fillStyle = throat;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // 6 long curving stamens with golden-brown pollen anthers
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const len = radius * rand(rng, 0.46, 0.62);
    const ex = Math.cos(a) * len;
    const ey = Math.sin(a) * len;
    ctx.strokeStyle = rgba('#fffce6', 0.88 * dim);
    ctx.lineWidth = Math.max(1.6, radius * 0.018);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(ex * 0.55 - ey * 0.14, ey * 0.55 + ex * 0.14, ex, ey);
    ctx.stroke();

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a + 0.9);
    ctx.fillStyle = '#c85a16';
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.068, radius * 0.026, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/** 5-petal notched Sakura blossom matching ref img 5 */
function drawSakuraBlossom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  primary: string,
  secondary: string,
  dim = 1
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  const deepCore = shadeColor(primary, -0.52);
  const blush = mixColor(secondary, '#ffdbe6', 0.45);
  const tip = mixColor(secondary, '#fff2f6', 0.72);

  // Soft dark rim shadow to cleanly stack 18 blossoms
  const sh = ctx.createRadialGradient(0, 2, radius * 0.2, 0, 0, radius * 1.12);
  sh.addColorStop(0, rgba('#090306', 0.58));
  sh.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.rotate(a);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-radius * 0.52, -radius * 0.22, -radius * 0.58, -radius * 0.86, -radius * 0.16, -radius);
    // Signature sakura notch
    ctx.lineTo(0, -radius * 0.82);
    ctx.lineTo(radius * 0.16, -radius);
    ctx.bezierCurveTo(radius * 0.58, -radius * 0.86, radius * 0.52, -radius * 0.22, 0, 0);
    ctx.closePath();

    const pg = ctx.createLinearGradient(0, 0, 0, -radius);
    pg.addColorStop(0, deepCore);
    pg.addColorStop(0.28, shadeColor(primary, -(1 - dim) * 0.2));
    pg.addColorStop(0.62, shadeColor(blush, -(1 - dim) * 0.16));
    pg.addColorStop(1, shadeColor(tip, -(1 - dim) * 0.1));
    ctx.fillStyle = pg;
    ctx.fill();

    ctx.strokeStyle = rgba(tip, 0.55 * dim);
    ctx.lineWidth = Math.max(0.8, radius * 0.025);
    ctx.stroke();

    ctx.restore();
  }

  // Deep burgundy center + tiny stamen speckles
  const cg = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.28);
  cg.addColorStop(0, '#5a0e29');
  cg.addColorStop(1, rgba('#5a0e29', 0));
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.strokeStyle = rgba('#ffd6e4', 0.65 * dim);
    ctx.lineWidth = Math.max(0.7, radius * 0.018);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * radius * 0.28, Math.sin(a) * radius * 0.28);
    ctx.stroke();
    ctx.fillStyle = '#ffe8b8';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * radius * 0.3, Math.sin(a) * radius * 0.3, Math.max(0.9, radius * 0.032), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Cratered taupe-grey full moon matching ref img 5 */
function drawCrateredFullMoon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rng: Rng) {
  ctx.save();
  // Atmospheric soft lunar corona
  const glow = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.48);
  glow.addColorStop(0, rgba('#c8b6ad', 0.32));
  glow.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.48, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const base = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.26, r * 0.08, cx, cy, r);
  base.addColorStop(0, '#c8b6ac');
  base.addColorStop(0.55, '#8f7b72');
  base.addColorStop(0.88, '#4e413c');
  base.addColorStop(1, '#261e1c');
  ctx.fillStyle = base;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Realistic soft dark lunar maria blobs
  const maria = [
    [-0.3, -0.22, 0.36],
    [0.14, -0.34, 0.28],
    [0.24, 0.14, 0.34],
    [-0.22, 0.28, 0.26],
    [-0.02, -0.02, 0.24],
    [-0.5, 0.08, 0.22],
  ];
  for (const [mx, my, mr] of maria) {
    const px = cx + mx * r;
    const py = cy + my * r;
    const rad = mr * r;
    const mg = ctx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
    mg.addColorStop(0, rgba('#3d2f2b', 0.62));
    mg.addColorStop(0.6, rgba('#4e3f3a', 0.36));
    mg.addColorStop(1, rgba('#000000', 0));
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine craters
  for (let i = 0; i < 42; i++) {
    const cr = rand(rng, r * 0.025, r * 0.09);
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * r * 0.9;
    const px = cx + Math.cos(a) * d;
    const py = cy + Math.sin(a) * d;
    ctx.fillStyle = rgba('#2e2220', 0.28);
    ctx.beginPath();
    ctx.arc(px, py, cr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#e4d5cd', 0.18);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px - 1, py - 1, cr * 0.9, 0.6, 2.5);
    ctx.stroke();
  }

  ctx.restore();
}

/** Lush multi-layered ruffled Peony */
function drawRealisticPeony(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  primary: string,
  secondary: string,
  accent: string,
  rng: Rng,
  dim = 1
) {
  ctx.save();
  ctx.translate(cx, cy);
  const deep = shadeColor(primary, -0.5);
  const rim = mixColor(accent, '#fff5f7', 0.65);

  const rings = [
    { count: 10, r: 1.0, w: 0.66, sh: -0.22 },
    { count: 9, r: 0.8, w: 0.56, sh: -0.05 },
    { count: 8, r: 0.6, w: 0.46, sh: 0.1 },
    { count: 7, r: 0.4, w: 0.34, sh: 0.22 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const a = (i / ring.count) * Math.PI * 2 + rand(rng, -0.22, 0.22);
      const pr = radius * ring.r * rand(rng, 0.9, 1.08);
      const pw = pr * ring.w;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-pw, -pr * 0.4, -pw * 0.9, -pr * 0.98, -pw * 0.2, -pr * 1.02);
      ctx.quadraticCurveTo(0, -pr * 0.92, pw * 0.22, -pr * 1.04);
      ctx.bezierCurveTo(pw * 0.92, -pr * 0.95, pw, -pr * 0.38, 0, 0);
      ctx.closePath();

      const pg = ctx.createLinearGradient(0, 0, 0, -pr);
      pg.addColorStop(0, shadeColor(deep, -(1 - dim) * 0.2));
      pg.addColorStop(0.5, shadeColor(ring.sh > 0 ? secondary : primary, ring.sh));
      pg.addColorStop(1, rim);
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = rgba(rim, 0.48 * dim);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Soft golden-cream inner heart
  const cg = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.24);
  cg.addColorStop(0, '#fff2c2');
  cg.addColorStop(0.55, rgba(secondary, 0.7));
  cg.addColorStop(1, rgba(primary, 0));
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Realistic Phalaenopsis Orchid */
function drawOrchidBlossom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  primary: string,
  secondary: string,
  accent: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  const rim = mixColor(secondary, '#ffffff', 0.65);

  // 3 narrow sepals behind
  for (const a of [-Math.PI / 2, Math.PI * 0.72, Math.PI * 0.28]) {
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(radius * 0.34, -radius * 0.28, radius * 0.85, -radius * 0.26, radius, 0);
    ctx.bezierCurveTo(radius * 0.85, radius * 0.26, radius * 0.34, radius * 0.28, 0, 0);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, 0, radius, 0);
    sg.addColorStop(0, shadeColor(primary, -0.15));
    sg.addColorStop(0.55, secondary);
    sg.addColorStop(1, rim);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = rgba(rim, 0.45);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // 2 broad rounded butterfly wing petals
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.rotate(side * 0.14);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      side * radius * 0.22,
      -radius * 0.68,
      side * radius * 0.98,
      -radius * 0.74,
      side * radius * 1.05,
      -radius * 0.04
    );
    ctx.bezierCurveTo(
      side * radius * 0.98,
      radius * 0.56,
      side * radius * 0.34,
      radius * 0.44,
      0,
      0
    );
    ctx.closePath();
    const wg = ctx.createRadialGradient(side * radius * 0.4, 0, 2, side * radius * 0.52, 0, radius * 0.9);
    wg.addColorStop(0, mixColor(primary, secondary, 0.35));
    wg.addColorStop(0.68, secondary);
    wg.addColorStop(1, rim);
    ctx.fillStyle = wg;
    ctx.fill();
    ctx.strokeStyle = rgba(rim, 0.6);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Ornate crimson-gold labellum lip
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-radius * 0.26, radius * 0.14, -radius * 0.22, radius * 0.52, 0, radius * 0.6);
  ctx.bezierCurveTo(radius * 0.22, radius * 0.52, radius * 0.26, radius * 0.14, 0, 0);
  ctx.closePath();
  const lg = ctx.createRadialGradient(0, radius * 0.2, 1, 0, radius * 0.24, radius * 0.42);
  lg.addColorStop(0, accent);
  lg.addColorStop(0.45, shadeColor(primary, 0.08));
  lg.addColorStop(1, shadeColor(primary, -0.45));
  ctx.fillStyle = lg;
  ctx.fill();

  ctx.restore();
}

/** Rich veined Butterfly with varied wing gradients */
function drawDetailedButterfly(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  rot: number,
  wingFlap: number,
  primary: string,
  secondary: string,
  accent: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 74 * scale);
  glow.addColorStop(0, rgba(secondary, 0.36));
  glow.addColorStop(1, rgba('#000000', 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 74 * scale, 0, Math.PI * 2);
  ctx.fill();

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side * wingFlap, 1);

    // Upper forewing
    ctx.beginPath();
    ctx.moveTo(0, -4 * scale);
    ctx.bezierCurveTo(22 * scale, -48 * scale, 68 * scale, -66 * scale, 78 * scale, -34 * scale);
    ctx.bezierCurveTo(80 * scale, -6 * scale, 48 * scale, 10 * scale, 4 * scale, 4 * scale);
    ctx.closePath();
    const ug = ctx.createLinearGradient(0, 0, 78 * scale, -48 * scale);
    ug.addColorStop(0, shadeColor(primary, -0.35));
    ug.addColorStop(0.42, primary);
    ug.addColorStop(0.78, secondary);
    ug.addColorStop(1, mixColor(secondary, '#0e0b22', 0.55));
    ctx.fillStyle = ug;
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.72);
    ctx.lineWidth = Math.max(1, 1.8 * scale);
    ctx.stroke();

    // Wing veins
    ctx.strokeStyle = rgba(accent, 0.42);
    ctx.lineWidth = Math.max(0.7, 1 * scale);
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(4 * scale, -2 * scale);
      ctx.quadraticCurveTo(38 * scale, (-28 + i * 9) * scale, (72 - i * 8) * scale, (-36 + i * 13) * scale);
      ctx.stroke();
    }

    // Lower hindwing
    ctx.beginPath();
    ctx.moveTo(2 * scale, 4 * scale);
    ctx.bezierCurveTo(42 * scale, 6 * scale, 58 * scale, 32 * scale, 44 * scale, 54 * scale);
    ctx.bezierCurveTo(28 * scale, 64 * scale, 8 * scale, 44 * scale, 0, 12 * scale);
    ctx.closePath();
    const lg = ctx.createLinearGradient(0, 4 * scale, 48 * scale, 52 * scale);
    lg.addColorStop(0, primary);
    lg.addColorStop(0.62, secondary);
    lg.addColorStop(1, shadeColor(primary, -0.45));
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.58);
    ctx.lineWidth = Math.max(0.9, 1.3 * scale);
    ctx.stroke();

    // Luminous rim pearl dots
    ctx.fillStyle = accent;
    for (let d = 0; d < 4; d++) {
      ctx.beginPath();
      ctx.arc((64 - d * 9) * scale, (-34 + d * 12) * scale, 2 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Body & curved antennae
  ctx.fillStyle = '#0e0c18';
  ctx.beginPath();
  ctx.ellipse(0, 6 * scale, 3.6 * scale, 20 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.72);
  ctx.lineWidth = 1.2 * scale;
  ctx.beginPath();
  ctx.moveTo(-1 * scale, -12 * scale);
  ctx.quadraticCurveTo(-12 * scale, -32 * scale, -18 * scale, -38 * scale);
  ctx.moveTo(1 * scale, -12 * scale);
  ctx.quadraticCurveTo(12 * scale, -32 * scale, 18 * scale, -38 * scale);
  ctx.stroke();

  ctx.restore();
}

/* ─────────────────────────── SCENE COMPOSERS (ALL 14 NON-MORPHO) ─────────────────────────── */

function renderSceneToCanvas(ctx: CanvasRenderingContext2D, config: AnimationConfig) {
  const { template, palette, seed } = config;
  const rng = createRng(seed * 131 + 17);

  ctx.clearRect(0, 0, REF_W, REF_ART);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, REF_W, REF_ART);

  if (template === 'sunflower') {
    // Tilted ~14° CCW woven vintage kraft/newspaper cone wrap (ref img 1)
    ctx.save();
    ctx.translate(362, 430);
    ctx.rotate(-0.22);

    // Back inner newspaper cone lining
    ctx.beginPath();
    ctx.moveTo(-185, -185);
    ctx.lineTo(222, -162);
    ctx.lineTo(22, 232);
    ctx.lineTo(-10, 232);
    ctx.closePath();
    const backPaper = ctx.createLinearGradient(-180, -180, 190, 80);
    backPaper.addColorStop(0, '#5a432b');
    backPaper.addColorStop(0.5, '#8c6e49');
    backPaper.addColorStop(1, '#4c3823');
    ctx.fillStyle = backPaper;
    ctx.fill();

    // Subtle newsprint hatching texture on back wrap
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = rgba('#22160c', 0.45);
    ctx.lineWidth = 1.6;
    for (let y = -190; y < 230; y += 9) {
      ctx.beginPath();
      ctx.moveTo(-200, y);
      ctx.lineTo(230, y - 16);
      ctx.stroke();
    }
    ctx.restore();

    // Emerald stems & leaves inside cone
    const stems = [
      [-92, -165, -8, 175],
      [-32, -205, 0, 178],
      [42, -238, 6, 178],
      [108, -145, 14, 178],
      [135, -35, 16, 180],
    ];
    stems.forEach(([sx, sy, ex, ey]) => {
      ctx.strokeStyle = shadeColor(palette.leaf, -0.15);
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo((sx + ex) * 0.5, (sy + ey) * 0.4, ex, ey);
      ctx.stroke();
      ctx.strokeStyle = shadeColor(palette.leaf, 0.28);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    });

    // Crisp serrated sunflower leaves
    drawLeaf(ctx, -64, -148, 92, 26, -2.15, palette.leaf, '#5a9435', true);
    drawLeaf(ctx, 88, -148, 98, 28, -0.78, palette.leaf, '#5a9435', true);
    drawLeaf(ctx, 18, -98, 86, 25, -1.6, shadeColor(palette.leaf, -0.15), '#4e852d', true);
    drawLeaf(ctx, -108, -68, 82, 24, -2.55, shadeColor(palette.leaf, -0.2), '#4e852d', true);
    drawLeaf(ctx, 118, -18, 78, 23, -0.45, shadeColor(palette.leaf, -0.22), '#4e852d', true);

    // Delicate white baby's breath clusters peeking around bouquet
    drawBabysBreath(ctx, -142, -162, 1.05, -0.65, rng, '#fff6eb', '#567a3f');
    drawBabysBreath(ctx, -18, -238, 0.9, -0.12, rng, '#fff6eb', '#567a3f');
    drawBabysBreath(ctx, 148, -148, 1.15, 0.72, rng, '#fff6eb', '#567a3f');

    // Multi-angle sunflowers (back -> front hero!)
    const blooms: Array<[number, number, number, number, number, number, number]> = [
      // [x, y, radius, yaw, pitch, rot, dim]
      [-114, -142, 62, 0.52, -0.15, -0.3, 0.78],
      [48, -232, 60, -0.18, 0.42, 0.25, 0.85],
      [112, -138, 72, -0.36, -0.18, 0.35, 0.9],
      [-108, -42, 60, 0.56, 0.2, -0.4, 0.82],
      [-28, -136, 78, 0.14, 0.12, 0.1, 0.98],
      [138, -24, 68, -0.48, 0.26, 0.5, 0.84],
      [68, 72, 64, -0.28, -0.15, 0.2, 0.86],
      [20, -18, 92, 0.04, 0.06, -0.08, 1.06], // Front Hero Sunflower
    ];
    for (const [bx, by, br, yaw, pitch, rot, dim] of blooms) {
      drawRealisticSunflower(ctx, bx, by, br, yaw, pitch, rot, palette.primary, palette.secondary, palette.accent, rng, dim);
    }

    // Front folded woven kraft/newspaper cone wrap (diagonal crisp cross!)
    const frontLeft = () => {
      ctx.beginPath();
      ctx.moveTo(-200, -132);
      ctx.bezierCurveTo(-154, -8, -76, 118, -16, 224);
      ctx.lineTo(42, 224);
      ctx.lineTo(14, 48);
      ctx.quadraticCurveTo(-84, -34, -200, -132);
      ctx.closePath();
    };
    frontLeft();
    const flg = ctx.createLinearGradient(-190, -110, 42, 180);
    flg.addColorStop(0, '#c8a57a');
    flg.addColorStop(0.32, '#e2c399');
    flg.addColorStop(0.68, '#b69062');
    flg.addColorStop(1, '#785836');
    ctx.fillStyle = flg;
    ctx.fill();

    // Woven newsprint text stripe lines inside left wrap
    ctx.save();
    frontLeft();
    ctx.clip();
    for (let i = -24; i < 24; i++) {
      ctx.strokeStyle = i % 3 === 0 ? rgba('#2e1c0e', 0.58) : rgba('#5e4126', 0.36);
      ctx.lineWidth = i % 4 === 0 ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(-210 + i * 11, -150);
      ctx.lineTo(-40 + i * 11, 250);
      ctx.stroke();
    }
    for (let y = -130; y < 230; y += 11) {
      ctx.strokeStyle = rgba('#382313', 0.32);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-220, y);
      ctx.lineTo(90, y - 48);
      ctx.stroke();
    }
    ctx.restore();

    // Right front folded diagonal lip overlapping lower skirt
    const frontRight = () => {
      ctx.beginPath();
      ctx.moveTo(222, -112);
      ctx.bezierCurveTo(164, 18, 86, 132, 34, 224);
      ctx.lineTo(-18, 224);
      ctx.quadraticCurveTo(22, 108, 128, -4);
      ctx.closePath();
    };
    frontRight();
    const frg = ctx.createLinearGradient(220, -100, -12, 220);
    frg.addColorStop(0, '#d8b68c');
    frg.addColorStop(0.45, '#b68e60');
    frg.addColorStop(1, '#5d4227');
    ctx.fillStyle = frg;
    ctx.fill();
    ctx.save();
    frontRight();
    ctx.clip();
    for (let y = -120; y < 230; y += 9) {
      ctx.strokeStyle = rgba('#2d1a0d', 0.38);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-40, y + 60);
      ctx.lineTo(240, y - 35);
      ctx.stroke();
    }
    ctx.restore();

    // Crisp flared wrapped bottom handle skirt below waist
    ctx.beginPath();
    ctx.moveTo(-18, 224);
    ctx.lineTo(34, 224);
    ctx.lineTo(66, 336);
    ctx.lineTo(-42, 336);
    ctx.closePath();
    const skG = ctx.createLinearGradient(-42, 224, 66, 336);
    skG.addColorStop(0, '#6a4b2e');
    skG.addColorStop(0.45, '#c4a277');
    skG.addColorStop(0.85, '#8f6c47');
    skG.addColorStop(1, '#4c341f');
    ctx.fillStyle = skG;
    ctx.fill();
    for (let i = -3; i <= 3; i++) {
      ctx.strokeStyle = rgba('#322011', 0.42);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(8 + i * 7, 224);
      ctx.lineTo(12 + i * 16, 336);
      ctx.stroke();
    }

    // Dainty rustic twine bow at narrow waist
    ctx.strokeStyle = '#d8bc93';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-22, 224);
    ctx.quadraticCurveTo(8, 232, 38, 224);
    ctx.stroke();
    drawRealisticSatinBow(ctx, 8, 224, 0.46, '#c8a67c', { notch: false, tailLen: 68, tailSpread: 26 });

    ctx.restore();
    return;
  }

  if (template === 'lavender-bouquet') {
    // Translucent pleated periwinkle organza lavender bouquet + gift tag + trailing ribbon (ref img 2)
    const cx = 360;
    const tieY = 602;

    // Back translucent pleated organza fan
    ctx.beginPath();
    ctx.moveTo(cx - 214, 344);
    ctx.quadraticCurveTo(cx - 140, 278, cx, 302);
    ctx.quadraticCurveTo(cx + 160, 274, cx + 224, 346);
    ctx.quadraticCurveTo(cx + 148, 468, cx + 38, tieY);
    ctx.lineTo(cx - 38, tieY);
    ctx.quadraticCurveTo(cx - 144, 468, cx - 214, 344);
    ctx.closePath();
    const bgWrap = ctx.createLinearGradient(cx - 210, 300, cx + 220, tieY);
    bgWrap.addColorStop(0, rgba(palette.secondary, 0.55));
    bgWrap.addColorStop(0.5, rgba(palette.primary, 0.32));
    bgWrap.addColorStop(1, rgba('#a5b8ff', 0.48));
    ctx.fillStyle = bgWrap;
    ctx.fill();
    ctx.strokeStyle = rgba('#d8e2ff', 0.65);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Lush fan of 32 tall lavender stems & floret spikes!
    const stemCount = 32;
    for (let i = 0; i < stemCount; i++) {
      const u = i / (stemCount - 1) - 0.5;
      const spreadAngle = u * 1.18 + rand(rng, -0.04, 0.04);
      const len = 290 + (1 - Math.abs(u) * 1.3) * 86 + rand(rng, -18, 26);
      const tx = cx + Math.sin(spreadAngle) * len;
      const ty = 432 - Math.cos(spreadAngle) * len * 0.92;
      const bx = cx + u * 52;
      const by = 776 + Math.abs(u) * 16;

      // Slender straight blue-green lavender stem
      ctx.strokeStyle = i % 2 === 0 ? '#3a5374' : '#58789e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(cx + u * 26, tieY - 22, tx, ty);
      ctx.stroke();

      // Overlapping rounded violet-indigo florets packing the spike top
      const floretRows = 13;
      for (let r = 0; r < floretRows; r++) {
        const f = r / (floretRows - 1);
        const fx = tx + (cx + u * 26 - tx) * f * 0.48;
        const fy = ty + (tieY - 22 - ty) * f * 0.48;
        const rad = (5.4 + Math.sin(f * Math.PI) * 3.8) * rand(rng, 0.9, 1.12);
        const cols = [-1, 0, 1];
        for (const c of cols) {
          const ox = fx + c * rad * 0.9 + rand(rng, -1.6, 1.6);
          const oy = fy + rand(rng, -2.2, 2.2);
          const g = ctx.createRadialGradient(ox - rad * 0.28, oy - rad * 0.28, 0.5, ox, oy, rad);
          g.addColorStop(0, mixColor(palette.accent, '#f0e4ff', 0.45));
          g.addColorStop(0.45, palette.secondary);
          g.addColorStop(0.85, palette.primary);
          g.addColorStop(1, shadeColor(palette.primary, -0.45));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(ox, oy, rad * 0.78, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Translucent front pleated organza flaps overlapping crisply
    const drawOrganzaFlap = (pts: Array<[number, number]>, alpha: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        ctx.quadraticCurveTo(prev[0], (prev[1] + curr[1]) * 0.5, curr[0], curr[1]);
      }
      ctx.closePath();
      const fg = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[pts.length - 1][0], pts[pts.length - 1][1]);
      fg.addColorStop(0, rgba('#cdd8ff', alpha * 1.15));
      fg.addColorStop(0.48, rgba(palette.secondary, alpha * 0.55));
      fg.addColorStop(1, rgba(palette.primary, alpha * 0.85));
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.strokeStyle = rgba('#e4ecff', Math.min(0.9, alpha * 1.8));
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    };

    drawOrganzaFlap(
      [
        [cx - 216, 354],
        [cx - 102, 412],
        [cx + 32, tieY + 6],
        [cx - 32, tieY + 6],
        [cx - 152, 492],
      ],
      0.46
    );
    drawOrganzaFlap(
      [
        [cx + 228, 352],
        [cx + 122, 416],
        [cx - 18, tieY + 6],
        [cx + 34, tieY + 6],
        [cx + 160, 494],
      ],
      0.46
    );

    // Lower flared chiffon skirt covering upper stems
    drawOrganzaFlap(
      [
        [cx - 32, tieY],
        [cx + 32, tieY],
        [cx + 68, 692],
        [cx - 56, 692],
      ],
      0.4
    );

    // Ribbon tie wrap at waist + long sweeping tail curve down-right
    ctx.strokeStyle = mixColor(palette.ribbon, '#8ea4ff', 0.45);
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 28, tieY);
    ctx.quadraticCurveTo(cx, tieY + 10, cx + 28, tieY);
    ctx.stroke();

    // Long flowing ribbon tail sweeping down-right (signature ref img 2 detail)
    ctx.strokeStyle = mixColor(palette.ribbon, '#a5b8ff', 0.4);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx + 18, tieY + 6);
    ctx.bezierCurveTo(cx + 68, tieY + 86, cx + 128, 768, cx + 258, 782);
    ctx.stroke();

    // Dangling rectangular lavender gift tag
    ctx.save();
    ctx.translate(cx + 26, tieY + 34);
    ctx.rotate(-0.22);
    // Tag string
    ctx.strokeStyle = rgba('#d8e2ff', 0.85);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, -24);
    ctx.lineTo(14, 0);
    ctx.stroke();
    // Tag card
    ctx.beginPath();
    ctx.roundRect(0, 0, 46, 92, 4);
    const tg = ctx.createLinearGradient(0, 0, 46, 92);
    tg.addColorStop(0, '#c6d2ff');
    tg.addColorStop(0.55, '#8f9ee8');
    tg.addColorStop(1, '#5867bd');
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.strokeStyle = rgba('#eff4ff', 0.8);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Hole punch
    ctx.fillStyle = '#1b1d38';
    ctx.beginPath();
    ctx.arc(23, 12, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dainty bow knot
    drawRealisticSatinBow(ctx, cx, tieY, 0.42, palette.ribbon, { notch: true, tailLen: 74, tailSpread: 34 });
    return;
  }

  if (template === 'daisy-bouquet') {
    // Tight unwrapped hand-tied bouquet of 12 multi-angle white daisies + peach satin bow (ref img 3)
    const cx = 360;
    const tieY = 474;

    // Dense exposed green stems tightly gathered at bow
    for (let i = 0; i < 20; i++) {
      const u = i / 19 - 0.5;
      const sx = cx + u * 188 + rand(rng, -6, 6);
      const sy = 310 + Math.abs(u) * 65 + rand(rng, -15, 18);
      const ex = cx + u * 102 + rand(rng, -5, 5);
      const ey = 774 + rand(rng, -12, 16);

      ctx.strokeStyle = i % 2 === 0 ? shadeColor(palette.leaf, -0.18) : shadeColor(palette.leaf, 0.16);
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx + u * 20, tieY, ex, ey);
      ctx.stroke();

      // Highlight edge on each stem
      ctx.strokeStyle = rgba('#b4e070', 0.34);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Flat cut amber-green stem end
      ctx.fillStyle = '#9b8e4e';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lush emerald leaves nestled behind blossoms
    drawLeaf(ctx, cx - 58, 392, 82, 22, -2.15, palette.leaf, '#69a845');
    drawLeaf(ctx, cx + 62, 388, 86, 23, -0.92, palette.leaf, '#69a845');
    drawLeaf(ctx, cx - 32, 434, 62, 18, -2.4, shadeColor(palette.leaf, -0.2), '#528e34');
    drawLeaf(ctx, cx + 38, 432, 64, 18, -0.7, shadeColor(palette.leaf, -0.2), '#528e34');

    // 12 varied-perspective white daisies (back -> front hero)
    const daisies: Array<[number, number, number, number, number, number, number]> = [
      [cx + 68, 134, 72, -0.2, 0.25, 0.1, 0.88],
      [cx - 86, 174, 74, 0.32, 0.18, -0.2, 0.9],
      [cx + 12, 210, 74, -0.05, 0.22, 0.35, 0.88],
      [cx - 146, 248, 60, 0.58, 0.08, -0.45, 0.84],
      [cx + 128, 250, 66, -0.48, 0.14, 0.25, 0.88],
      [cx - 80, 266, 76, 0.22, 0.08, -0.1, 0.96],
      [cx + 142, 342, 66, -0.52, -0.12, 0.4, 0.9],
      [cx - 128, 396, 62, 0.48, -0.18, -0.35, 0.86],
      [cx - 64, 348, 64, 0.24, -0.06, 0.2, 0.86],
      [cx + 38, 340, 88, 0.02, 0.04, -0.08, 1.05], // Hero foreground daisy
    ];
    for (const [dx, dy, dr, yaw, pitch, rot, dim] of daisies) {
      drawRealisticDaisy(ctx, dx, dy, dr, yaw, pitch, rot, palette.secondary, palette.primary, rng, dim);
    }

    // Luminous peach-champagne satin bow with long notched tails (signature ref img 3)
    drawRealisticSatinBow(ctx, cx, tieY, 1.08, palette.ribbon, {
      notch: true,
      tailLen: 215,
      tailSpread: 92,
    });
    return;
  }

  if (template === 'lily-bouquet') {
    // Dramatic close-up of 2 giant open pink-white stargazer lilies + 1 closed bud (ref img 4)
    const cx = 360;

    // Thick green stems rising straight from bottom frame edge
    ctx.strokeStyle = shadeColor(palette.leaf, -0.1);
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 8, 818);
    ctx.quadraticCurveTo(cx + 14, 520, cx - 12, 224);
    ctx.stroke();

    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(cx + 12, 818);
    ctx.quadraticCurveTo(cx - 28, 640, cx - 124, 502);
    ctx.stroke();

    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(cx + 14, 818);
    ctx.quadraticCurveTo(cx + 84, 650, cx + 144, 502);
    ctx.stroke();

    // Long arching sharp emerald lily leaves
    drawLeaf(ctx, cx + 12, 748, 220, 30, -2.42, palette.leaf, '#6eb854');
    drawLeaf(ctx, cx + 22, 682, 240, 32, -2.02, shadeColor(palette.leaf, -0.12), '#5ea646');
    drawLeaf(ctx, cx + 12, 622, 232, 30, -0.58, palette.leaf, '#6eb854');
    drawLeaf(ctx, cx + 24, 488, 200, 26, -0.78, shadeColor(palette.leaf, 0.08), '#7ec862');
    drawLeaf(ctx, cx - 22, 464, 185, 24, -2.5, shadeColor(palette.leaf, -0.18), '#569c40');

    // Vertical closed pink lily bud on the right
    ctx.save();
    ctx.translate(cx + 150, 486);
    ctx.rotate(0.18);
    ctx.beginPath();
    ctx.moveTo(0, 62);
    ctx.bezierCurveTo(-52, 22, -46, -68, 0, -148);
    ctx.bezierCurveTo(46, -68, 52, 22, 0, 62);
    ctx.closePath();
    const budG = ctx.createRadialGradient(-10, -40, 4, 0, -10, 128);
    budG.addColorStop(0, '#ffffff');
    budG.addColorStop(0.28, mixColor(palette.secondary, '#ffa8c8', 0.45));
    budG.addColorStop(0.75, palette.primary);
    budG.addColorStop(1, '#4a6b32');
    ctx.fillStyle = budG;
    ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.8);
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();

    // Giant lower-left open lily
    drawStargazerLily(ctx, cx - 108, 514, 178, -0.22, palette.primary, palette.secondary, palette.accent, rng, 0.98);
    // Giant upper hero open lily
    drawStargazerLily(ctx, cx + 4, 214, 198, 0.16, palette.primary, palette.secondary, palette.accent, rng, 1.04);
    return;
  }

  if (template === 'sakura-branch') {
    // Cratered taupe-grey full moon behind sakura bouquet in glossy clear cellophane cone (ref img 5)
    drawCrateredFullMoon(ctx, 266, 208, 122, rng);

    const cx = 368;
    const tieY = 588;

    // Slender exposed woody cherry stems dipping below bow
    for (let i = 0; i < 16; i++) {
      const u = i / 15 - 0.5;
      ctx.strokeStyle = i % 2 === 0 ? '#5c3c36' : '#855c54';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx + u * 165, 316 + Math.abs(u) * 32);
      ctx.quadraticCurveTo(cx + u * 34, tieY - 12, cx + u * 84 + rand(rng, -6, 6), 792 + rand(rng, -10, 12));
      ctx.stroke();
    }

    // Airy rounded dome of 19 crisp 5-petal blush sakura blossoms
    const blossoms: Array<[number, number, number, number, number]> = [
      [cx - 88, 166, 46, 0.2, 0.92],
      [cx - 8, 172, 48, -0.3, 0.95],
      [cx + 68, 186, 44, 0.4, 0.92],
      [cx - 142, 214, 48, -0.1, 0.98],
      [cx + 124, 240, 44, 0.25, 0.9],
      [cx - 72, 244, 52, 0.5, 1.0],
      [cx + 6, 232, 50, -0.2, 0.98],
      [cx + 64, 272, 48, 0.35, 0.94],
      [cx - 134, 294, 46, -0.4, 0.94],
      [cx - 48, 304, 50, 0.15, 1.0],
      [cx + 26, 314, 46, -0.35, 0.96],
      [cx + 146, 312, 40, 0.2, 0.86],
      [cx - 156, 366, 44, 0.3, 0.9],
      [cx - 84, 368, 46, -0.25, 0.95],
      [cx + 8, 362, 44, 0.4, 0.92],
      [cx + 96, 368, 42, -0.1, 0.88],
      [cx - 122, 434, 44, 0.18, 0.9],
      [cx - 48, 428, 44, -0.32, 0.92],
      [cx + 28, 422, 42, 0.28, 0.9],
    ];
    for (const [bx, by, br, rot, dim] of blossoms) {
      drawSakuraBlossom(ctx, bx, by, br, rot, palette.primary, palette.secondary, dim);
    }

    // Translucent glossy clear cellophane cone wrap with wavy scalloped lip & white pleat streaks!
    ctx.beginPath();
    ctx.moveTo(cx - 126, 438);
    ctx.bezierCurveTo(cx - 64, 422, cx + 6, 448, cx + 48, 412);
    ctx.quadraticCurveTo(cx + 86, 386, cx + 118, 378);
    ctx.lineTo(cx + 24, tieY + 6);
    ctx.lineTo(cx - 18, tieY + 6);
    ctx.closePath();

    const cello = ctx.createLinearGradient(cx - 120, 410, cx + 110, tieY);
    cello.addColorStop(0, rgba('#ffffff', 0.14));
    cello.addColorStop(0.32, rgba('#e6e8f2', 0.08));
    cello.addColorStop(0.68, rgba('#ffffff', 0.18));
    cello.addColorStop(1, rgba('#cbd2e8', 0.12));
    ctx.fillStyle = cello;
    ctx.fill();

    // Razor-sharp glossy specular vertical pleat streaks (signature ref img 5)
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      const sx = cx - 120 + u * 234;
      const sy = 434 - u * 54 + Math.sin(u * Math.PI * 3) * 14;
      const ex = cx - 14 + u * 34;
      ctx.strokeStyle = i % 3 === 0 ? rgba('#ffffff', 0.68) : rgba('#dbe2f4', 0.32);
      ctx.lineWidth = i % 4 === 0 ? 2.6 : 1.1;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo((sx + ex) * 0.5 + (u - 0.5) * 18, (sy + tieY) * 0.5, ex, tieY + 12);
      ctx.stroke();
    }

    // Crisp white wavy scalloped cellophane top edge
    ctx.strokeStyle = rgba('#ffffff', 0.78);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 126, 438);
    ctx.bezierCurveTo(cx - 64, 422, cx + 6, 448, cx + 48, 412);
    ctx.quadraticCurveTo(cx + 86, 386, cx + 118, 378);
    ctx.stroke();

    // Deep violet-purple satin bow over exposed woody stems
    drawRealisticSatinBow(ctx, cx + 4, tieY, 0.88, palette.ribbon === '#e08fa5' ? '#7058b8' : palette.ribbon, {
      notch: true,
      tailLen: 122,
      tailSpread: 64,
    });
    return;
  }

  if (template === 'tulip') {
    // Compact dome of 13 cupped coral-red tulips inside ribbed flared kraft wrap (ref img 6)
    const cx = 360;
    const tieY = 602;

    // Back ribbed kraft paper wing flaps flaring wide at shoulders
    ctx.beginPath();
    ctx.moveTo(cx - 196, 206);
    ctx.quadraticCurveTo(cx - 220, 266, cx - 166, 388);
    ctx.lineTo(cx - 32, tieY);
    ctx.lineTo(cx + 32, tieY);
    ctx.lineTo(cx + 168, 388);
    ctx.quadraticCurveTo(cx + 220, 266, cx + 196, 206);
    ctx.closePath();
    const bgKraft = ctx.createLinearGradient(cx - 210, 200, cx + 210, tieY);
    bgKraft.addColorStop(0, shadeColor(palette.wrap, 0.25));
    bgKraft.addColorStop(0.5, shadeColor(palette.wrap, -0.18));
    bgKraft.addColorStop(1, shadeColor(palette.wrap, 0.22));
    ctx.fillStyle = bgKraft;
    ctx.fill();

    // Dense green tulip leaves & stems fanning up from waist
    for (let i = -4; i <= 4; i++) {
      ctx.strokeStyle = i % 2 === 0 ? palette.leaf : shadeColor(palette.leaf, 0.22);
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + i * 8, tieY - 12);
      ctx.quadraticCurveTo(cx + i * 24, 430, cx + i * 28, 300);
      ctx.stroke();
    }
    drawLeaf(ctx, cx - 64, 488, 128, 22, -2.02, palette.leaf, '#589c4c');
    drawLeaf(ctx, cx + 64, 488, 128, 22, -1.12, palette.leaf, '#589c4c');

    // Tiny green-gold filler sprigs peeking between tulips
    for (const [fx, fy] of [
      [cx - 88, 272],
      [cx + 6, 240],
      [cx + 84, 278],
      [cx - 28, 294],
      [cx + 46, 306],
    ]) {
      drawBabysBreath(ctx, fx, fy, 0.72, rand(rng, -0.35, 0.35), rng, '#f6ebb4', '#5c843c');
    }

    // Lush compact dome of 11 sculptural cupped tulips (back -> front)
    const tulips: Array<[number, number, number, number, number]> = [
      [cx - 82, 202, 1.02, -0.18, 0.88],
      [cx - 2, 184, 1.08, 0.04, 0.92],
      [cx + 86, 208, 1.04, 0.22, 0.88],
      [cx - 134, 278, 1.06, -0.34, 0.92],
      [cx - 48, 256, 1.12, -0.08, 0.98],
      [cx + 42, 260, 1.1, 0.14, 0.96],
      [cx + 126, 286, 1.02, 0.36, 0.88],
      [cx - 98, 336, 1.12, -0.16, 0.98],
      [cx + 2, 326, 1.16, 0.05, 1.02],
      [cx + 106, 342, 1.12, 0.24, 0.96],
      [cx - 42, 386, 1.18, -0.1, 1.06], // Front left hero
      [cx + 62, 392, 1.18, 0.12, 1.06], // Front right hero
    ];
    for (const [tx, ty, ts, ta, dim] of tulips) {
      drawCuppedTulip(ctx, tx, ty, ts, ta, palette.primary, palette.secondary, palette.accent, dim);
    }

    // Front ribbed kraft paper wrap sweeping around waist with deep creases
    const drawKraftSide = (side: -1 | 1) => {
      ctx.beginPath();
      ctx.moveTo(cx + side * 198, 294);
      ctx.bezierCurveTo(cx + side * 154, 428, cx + side * 76, 536, cx + side * 26, tieY);
      ctx.lineTo(cx, tieY + 6);
      ctx.quadraticCurveTo(cx + side * 52, 502, cx + side * 124, 404);
      ctx.closePath();

      const kg = ctx.createLinearGradient(cx + side * 198, 294, cx, tieY);
      kg.addColorStop(0, shadeColor(palette.wrap, 0.3));
      kg.addColorStop(0.45, palette.wrap);
      kg.addColorStop(1, shadeColor(palette.wrap, -0.45));
      ctx.fillStyle = kg;
      ctx.fill();

      // Ribbed diagonal pleat grooves
      ctx.save();
      ctx.clip();
      for (let i = 0; i < 12; i++) {
        const u = i / 11;
        ctx.strokeStyle = i % 2 === 0 ? rgba('#24140a', 0.48) : rgba('#f0cc9f', 0.22);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx + side * (110 + u * 96), 286 + u * 18);
        ctx.lineTo(cx + side * (u * 30), tieY + 12);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawKraftSide(-1);
    drawKraftSide(1);

    // Flared ribbed bottom kraft paper skirt below bow
    ctx.beginPath();
    ctx.moveTo(cx - 28, tieY);
    ctx.lineTo(cx + 28, tieY);
    ctx.quadraticCurveTo(cx + 68, 690, cx + 62, 764);
    ctx.quadraticCurveTo(cx, 782, cx - 62, 764);
    ctx.quadraticCurveTo(cx - 68, 690, cx - 28, tieY);
    ctx.closePath();
    const skG = ctx.createLinearGradient(cx - 64, tieY, cx + 64, 764);
    skG.addColorStop(0, shadeColor(palette.wrap, -0.42));
    skG.addColorStop(0.38, shadeColor(palette.wrap, 0.24));
    skG.addColorStop(0.68, palette.wrap);
    skG.addColorStop(1, shadeColor(palette.wrap, -0.45));
    ctx.fillStyle = skG;
    ctx.fill();
    for (let i = -4; i <= 4; i++) {
      ctx.strokeStyle = rgba('#22130a', 0.4);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + i * 6, tieY);
      ctx.lineTo(cx + i * 14, 768);
      ctx.stroke();
    }

    // Dusty rose-pink satin bow draping long tails over flared skirt
    drawRealisticSatinBow(ctx, cx, tieY + 4, 0.96, palette.ribbon, {
      notch: false,
      tailLen: 186,
      tailSpread: 68,
    });
    return;
  }

  if (template === 'rose') {
    // 3 sculptural glowing pink/crimson hero roses with hair-thin luminous silk swirl tendrils (ref img 7)
    const cx = 360;

    // Slender curved dark stem & serrated leaves at base
    ctx.strokeStyle = '#381e22';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 32, 818);
    ctx.quadraticCurveTo(cx - 12, 620, cx + 64, 344);
    ctx.stroke();
    ctx.strokeStyle = '#8b4c5e';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Subtle secondary stem for mid-left rose
    ctx.strokeStyle = '#402026';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx - 18, 690);
    ctx.quadraticCurveTo(cx - 48, 560, cx - 102, 412);
    ctx.stroke();

    // Two dark emerald serrated rose leaves
    drawLeaf(ctx, cx - 22, 668, 128, 30, -2.52, '#1d3624', '#406a44', true);
    drawLeaf(ctx, cx + 2, 708, 108, 26, -0.58, '#193020', '#3a623f', true);

    // Lower-right deep velvety shadow rose for breathtaking depth contrast!
    drawLuminousSwirlRose(ctx, cx + 102, 524, 118, palette.primary, palette.secondary, palette.accent, rng, {
      dim: 0.42,
      tendrils: 14,
      warmCore: false,
    });

    // Mid-left bright glowing hero rose
    drawLuminousSwirlRose(ctx, cx - 102, 376, 126, palette.primary, palette.secondary, palette.accent, rng, {
      dim: 1.0,
      tendrils: 16,
      warmCore: true,
    });

    // Upper-right bright hero rose
    drawLuminousSwirlRose(ctx, cx + 82, 186, 134, palette.primary, palette.secondary, palette.accent, rng, {
      dim: 1.04,
      tendrils: 18,
      warmCore: true,
    });
    return;
  }

  if (template === 'orchid-vase') {
    const cx = 360;
    // Clear crystal glass vase with water refraction & bent submerged stems
    // Back vase mouth
    ctx.strokeStyle = rgba('#d4eeff', 0.52);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(cx, 508, 64, 14, 0, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Submerged stems inside glass
    ctx.strokeStyle = '#38754d';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - 12, 742);
    ctx.quadraticCurveTo(cx - 28, 608, cx - 4, 498);
    ctx.moveTo(cx + 16, 746);
    ctx.quadraticCurveTo(cx + 26, 616, cx + 12, 492);
    ctx.stroke();

    // Vase body silhouette
    ctx.beginPath();
    ctx.moveTo(cx - 64, 508);
    ctx.bezierCurveTo(cx - 118, 608, cx - 106, 730, cx - 64, 768);
    ctx.lineTo(cx + 64, 768);
    ctx.bezierCurveTo(cx + 106, 730, cx + 118, 608, cx + 64, 508);
    ctx.closePath();
    const vg = ctx.createLinearGradient(cx - 112, 508, cx + 112, 768);
    vg.addColorStop(0, rgba('#cfe8ff', 0.36));
    vg.addColorStop(0.25, rgba('#8ebce6', 0.14));
    vg.addColorStop(0.75, rgba('#5d89b8', 0.18));
    vg.addColorStop(1, rgba('#dcf2ff', 0.42));
    ctx.fillStyle = vg;
    ctx.fill();
    ctx.strokeStyle = rgba('#e0f4ff', 0.72);
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Water level meniscus + bright highlight reflection streak
    ctx.fillStyle = rgba('#82c8e8', 0.18);
    ctx.beginPath();
    ctx.ellipse(cx, 618, 86, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.78);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 64, 558);
    ctx.quadraticCurveTo(cx - 86, 646, cx - 54, 738);
    ctx.stroke();

    // Arching dark green orchid stem above vase
    ctx.strokeStyle = palette.leaf;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 4, 508);
    ctx.bezierCurveTo(cx - 28, 344, cx + 10, 210, cx + 96, 152);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 12, 508);
    ctx.bezierCurveTo(cx + 22, 392, cx - 64, 286, cx - 122, 238);
    ctx.stroke();

    // Broad glossy orchid leaves resting on rim
    drawLeaf(ctx, cx - 10, 514, 156, 36, -2.55, palette.leaf, '#549664');
    drawLeaf(ctx, cx + 10, 514, 148, 34, -0.58, palette.leaf, '#549664');

    // 6 velvet phalaenopsis orchids
    const orchids: Array<[number, number, number, number]> = [
      [cx + 88, 162, 62, 0.25],
      [cx + 24, 206, 68, -0.15],
      [cx - 32, 266, 66, 0.18],
      [cx - 108, 250, 58, -0.35],
      [cx + 58, 294, 62, 0.3],
      [cx - 48, 356, 60, -0.12],
    ];
    for (const [ox, oy, or, rot] of orchids) {
      drawOrchidBlossom(ctx, ox, oy, or, rot, palette.primary, palette.secondary, palette.accent);
    }
    return;
  }

  if (template === 'peony-vase') {
    const cx = 360;
    // Eucalyptus foliage fanning out
    for (const [lx, ly, len, ang] of [
      [cx - 60, 444, 148, -2.35],
      [cx + 60, 444, 148, -0.78],
      [cx - 18, 412, 134, -1.92],
      [cx + 24, 412, 134, -1.2],
    ]) {
      drawLeaf(ctx, lx, ly, len, 28, ang, palette.leaf, '#54856e');
    }

    // Lush overflowing ruffled peonies
    const peonies: Array<[number, number, number, number]> = [
      [cx - 88, 248, 72, 0.88],
      [cx + 92, 256, 70, 0.88],
      [cx + 4, 206, 78, 0.94],
      [cx - 118, 344, 68, 0.9],
      [cx + 118, 346, 70, 0.92],
      [cx - 38, 336, 86, 1.0],
      [cx + 48, 352, 82, 0.98],
    ];
    for (const [px, py, pr, dim] of peonies) {
      drawRealisticPeony(ctx, px, py, pr, palette.primary, palette.secondary, palette.accent, rng, dim);
    }

    // Ribbed artisanal ceramic amphora vase
    ctx.beginPath();
    ctx.moveTo(cx - 72, 464);
    ctx.lineTo(cx + 72, 464);
    ctx.bezierCurveTo(cx + 132, 558, cx + 118, 706, cx + 68, 764);
    ctx.lineTo(cx - 68, 764);
    ctx.bezierCurveTo(cx - 118, 706, cx - 132, 558, cx - 72, 464);
    ctx.closePath();
    const cg = ctx.createLinearGradient(cx - 124, 464, cx + 124, 764);
    cg.addColorStop(0, shadeColor(palette.wrap, -0.45));
    cg.addColorStop(0.28, shadeColor(palette.wrap, 0.34));
    cg.addColorStop(0.58, palette.wrap);
    cg.addColorStop(1, shadeColor(palette.wrap, -0.52));
    ctx.fillStyle = cg;
    ctx.fill();

    // Vertical ceramic flute ribs
    for (let i = -5; i <= 5; i++) {
      ctx.strokeStyle = i % 2 === 0 ? rgba('#fff0e2', 0.22) : rgba('#1c110c', 0.34);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + i * 12, 468);
      ctx.quadraticCurveTo(cx + i * 21, 616, cx + i * 11, 760);
      ctx.stroke();
    }

    // Rim lip highlight
    ctx.strokeStyle = rgba('#ffebd6', 0.52);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(cx, 464, 72, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  if (template === 'lotus-pond') {
    const cx = 360;
    const wy = 514;
    // Moonlit perspective pond water ripples
    const wg = ctx.createRadialGradient(cx, wy + 24, 24, cx, wy + 24, 340);
    wg.addColorStop(0, rgba(mixColor(palette.leaf, '#3ca69c', 0.5), 0.5));
    wg.addColorStop(0.55, rgba('#0f2d30', 0.42));
    wg.addColorStop(1, rgba('#000000', 0));
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.ellipse(cx, wy + 24, 340, 190, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 1; i <= 6; i++) {
      ctx.strokeStyle = rgba(palette.accent, 0.26 / (i * 0.42));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, wy + 36, 56 + i * 44, 18 + i * 18, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Waxy notched lily pads
    const drawPad = (px: number, py: number, rx: number, ry: number, notchAngle: number) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.ellipse(0, 0, rx, ry, 0, notchAngle + 0.16, notchAngle + Math.PI * 2 - 0.16);
      ctx.closePath();
      const pg = ctx.createRadialGradient(-rx * 0.2, -ry * 0.2, 4, 0, 0, rx);
      pg.addColorStop(0, shadeColor(palette.leaf, 0.28));
      pg.addColorStop(0.75, palette.leaf);
      pg.addColorStop(1, shadeColor(palette.leaf, -0.45));
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = rgba('#a2e8c0', 0.35);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    };
    drawPad(cx - 178, wy + 44, 118, 42, 0.3);
    drawPad(cx + 174, wy + 18, 108, 38, 2.7);
    drawPad(cx + 4, wy + 72, 166, 54, -0.8);

    // Multi-tiered Sacred Pink-Ivory Lotus Bloom
    const layers = [
      { n: 10, rx: 146, h: 72, sh: -0.25 },
      { n: 9, rx: 112, h: 98, sh: -0.05 },
      { n: 8, rx: 78, h: 118, sh: 0.15 },
      { n: 6, rx: 46, h: 104, sh: 0.3 },
    ];
    for (const lay of layers) {
      for (let i = 0; i < lay.n; i++) {
        const u = i / (lay.n - 1) - 0.5;
        const a = u * Math.PI * 0.96;
        ctx.save();
        ctx.translate(cx + u * lay.rx * 0.62, wy + 16);
        ctx.rotate(a * 0.68);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-36, -lay.h * 0.38, -32, -lay.h * 0.9, 0, -lay.h);
        ctx.bezierCurveTo(32, -lay.h * 0.9, 36, -lay.h * 0.38, 0, 0);
        ctx.closePath();
        const lg = ctx.createLinearGradient(0, 0, 0, -lay.h);
        lg.addColorStop(0, shadeColor(palette.primary, lay.sh - 0.2));
        lg.addColorStop(0.55, palette.secondary);
        lg.addColorStop(1, '#fff6f9');
        ctx.fillStyle = lg;
        ctx.fill();
        ctx.strokeStyle = rgba('#fff6f9', 0.65);
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    }
    // Glowing golden stamen crown
    const st = ctx.createRadialGradient(cx, wy - 28, 2, cx, wy - 28, 48);
    st.addColorStop(0, '#fff7cc');
    st.addColorStop(0.45, palette.accent);
    st.addColorStop(1, rgba(palette.accent, 0));
    ctx.fillStyle = st;
    ctx.beginPath();
    ctx.arc(cx, wy - 28, 48, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (template === 'nebula-rose') {
    const cx = 360;
    // Enchanted Velvet Rose under a Crystal Glass Bell Dome on Walnut Wood Base
    // Dark walnut wood base
    ctx.fillStyle = '#3b2216';
    ctx.beginPath();
    ctx.ellipse(cx, 728, 186, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    const bg = ctx.createLinearGradient(cx - 186, 682, cx + 186, 756);
    bg.addColorStop(0, '#21120a');
    bg.addColorStop(0.4, '#6d442b');
    bg.addColorStop(0.75, '#482818');
    bg.addColorStop(1, '#1a0e08');
    ctx.fillStyle = bg;
    ctx.fillRect(cx - 186, 694, 372, 34);
    ctx.beginPath();
    ctx.ellipse(cx, 694, 186, 42, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#52301d';
    ctx.fill();
    ctx.strokeStyle = rgba(palette.ribbon, 0.72);
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner stem, leaves & fallen crimson petals
    ctx.strokeStyle = '#2d5c3a';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(cx, 686);
    ctx.quadraticCurveTo(cx - 16, 520, cx + 6, 374);
    ctx.stroke();
    drawLeaf(ctx, cx - 8, 520, 96, 26, -2.35, palette.leaf, '#549664', true);
    drawLeaf(ctx, cx + 4, 560, 90, 24, -0.75, palette.leaf, '#549664', true);
    for (const [px, py, rot] of [
      [cx - 88, 696, 0.2],
      [cx - 32, 706, -0.4],
      [cx + 52, 694, 0.3],
      [cx + 98, 704, -0.25],
    ]) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = shadeColor(palette.primary, 0.1);
      ctx.beginPath();
      ctx.ellipse(0, 0, 20, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Glowing enchanted hero rose floating inside dome
    drawLuminousSwirlRose(ctx, cx, 356, 128, palette.primary, palette.secondary, palette.accent, rng, {
      dim: 1.06,
      tendrils: 14,
      warmCore: true,
    });

    // Crystal glass bell dome shell + crisp curved specular highlights
    ctx.beginPath();
    ctx.moveTo(cx - 168, 692);
    ctx.lineTo(cx - 168, 304);
    ctx.arc(cx, 304, 168, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + 168, 692);
    ctx.closePath();
    const glass = ctx.createLinearGradient(cx - 168, 220, cx + 168, 692);
    glass.addColorStop(0, rgba('#ffe8cf', 0.22));
    glass.addColorStop(0.22, rgba('#ffffff', 0.04));
    glass.addColorStop(0.78, rgba('#ffffff', 0.04));
    glass.addColorStop(1, rgba('#ffdba8', 0.24));
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = rgba('#fff0d6', 0.72);
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Long curved specular glass reflection ribbons
    ctx.strokeStyle = rgba('#ffffff', 0.7);
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 134, 650);
    ctx.lineTo(cx - 134, 308);
    ctx.arc(cx, 304, 134, Math.PI, Math.PI * 1.24);
    ctx.stroke();
    return;
  }

  if (template === 'heart') {
    const cx = 360;
    const cy = 382;
    // Solid emerald leaf base filling heart contour
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const t = (i / 80) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3) * 14.5;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 14.5;
      if (i === 0) ctx.moveTo(cx + hx, cy + hy);
      else ctx.lineTo(cx + hx, cy + hy);
    }
    ctx.closePath();
    ctx.fillStyle = shadeColor(palette.leaf, -0.32);
    ctx.fill();

    // Pack 34 tightly overlapping glowing roses completely filling the heart
    const spots: Array<[number, number, number]> = [];
    for (let y = -165; y <= 175; y += 52) {
      for (let x = -220; x <= 220; x += 56) {
        const nx = x / 185;
        const ny = -(y - 25) / 185;
        const f = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3);
        if (f < 0.08) {
          spots.push([cx + x + rand(rng, -12, 12), cy + y + rand(rng, -10, 10), rand(rng, 42, 58)]);
        }
      }
    }
    for (const [rx, ry, rr] of spots) {
      drawLuminousSwirlRose(ctx, rx, ry, rr, palette.primary, palette.secondary, palette.accent, rng, {
        dim: 0.96,
        tendrils: 4,
        warmCore: rng() > 0.45,
      });
    }

    // Lush satin bow centered right below heart apex
    drawRealisticSatinBow(ctx, cx, cy + 258, 0.92, palette.ribbon, { notch: true, tailLen: 120, tailSpread: 64 });
    return;
  }

  if (template === 'lantern') {
    // Glowing crescent moon (true cutout circle difference) + 3 ornate brass amber lanterns
    ctx.save();
    ctx.fillStyle = '#ffefbe';
    ctx.beginPath();
    ctx.arc(544, 152, 68, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(518, 134, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const drawLantern = (lx: number, ly: number, scale: number) => {
      // Brass hanging chain
      ctx.strokeStyle = palette.ribbon;
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, ly - 88 * scale);
      ctx.stroke();

      // Warm halo glow behind lantern
      const hg = ctx.createRadialGradient(lx, ly, 8 * scale, lx, ly, 160 * scale);
      hg.addColorStop(0, rgba('#fff0aa', 0.85));
      hg.addColorStop(0.38, rgba(palette.primary, 0.42));
      hg.addColorStop(1, rgba('#000000', 0));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(lx, ly, 160 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Brass dome cap
      ctx.fillStyle = '#8b5e24';
      ctx.beginPath();
      ctx.moveTo(lx - 58 * scale, ly - 52 * scale);
      ctx.quadraticCurveTo(lx, ly - 102 * scale, lx + 58 * scale, ly - 52 * scale);
      ctx.closePath();
      ctx.fill();

      // Luminous amber glass body
      const gg = ctx.createRadialGradient(lx, ly, 4 * scale, lx, ly, 62 * scale);
      gg.addColorStop(0, '#fffce0');
      gg.addColorStop(0.45, palette.secondary);
      gg.addColorStop(1, shadeColor(palette.primary, -0.35));
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.roundRect(lx - 48 * scale, ly - 52 * scale, 96 * scale, 118 * scale, 12 * scale);
      ctx.fill();

      // Ornate filigree ribs
      ctx.strokeStyle = '#3d240b';
      ctx.lineWidth = 4.5 * scale;
      ctx.strokeRect(lx - 48 * scale, ly - 52 * scale, 96 * scale, 118 * scale);
      ctx.beginPath();
      ctx.moveTo(lx - 18 * scale, ly - 52 * scale);
      ctx.lineTo(lx - 18 * scale, ly + 66 * scale);
      ctx.moveTo(lx + 18 * scale, ly - 52 * scale);
      ctx.lineTo(lx + 18 * scale, ly + 66 * scale);
      ctx.moveTo(lx - 48 * scale, ly + 8 * scale);
      ctx.lineTo(lx + 48 * scale, ly + 8 * scale);
      ctx.stroke();

      // Flame core
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(lx, ly + 12 * scale, 10 * scale, 22 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Brass pedestal base & tassel
      ctx.fillStyle = '#6c471b';
      ctx.beginPath();
      ctx.moveTo(lx - 58 * scale, ly + 66 * scale);
      ctx.lineTo(lx + 58 * scale, ly + 66 * scale);
      ctx.lineTo(lx + 38 * scale, ly + 92 * scale);
      ctx.lineTo(lx - 38 * scale, ly + 92 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.moveTo(lx, ly + 92 * scale);
      ctx.lineTo(lx, ly + 148 * scale);
      ctx.stroke();
    };

    drawLantern(192, 412, 0.92);
    drawLantern(360, 502, 1.18);
    drawLantern(528, 396, 0.86);
    return;
  }

  // 'butterfly' — Botanical moonlit flowering branches + swarm of veined butterflies
  ctx.strokeStyle = '#5c423c';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 742);
  ctx.quadraticCurveTo(220, 620, 410, 578);
  ctx.moveTo(720, 756);
  ctx.quadraticCurveTo(520, 646, 360, 608);
  ctx.stroke();

  for (const [bx, by, br] of [
    [98, 690, 32],
    [176, 650, 36],
    [258, 616, 30],
    [336, 594, 34],
    [426, 606, 32],
    [516, 642, 36],
    [608, 692, 32],
  ]) {
    drawSakuraBlossom(ctx, bx, by, br, rand(rng, -0.4, 0.4), palette.primary, palette.secondary, 0.94);
  }

  const swarm: Array<[number, number, number, number, number]> = [
    [360, 290, 1.56, -0.18, 0.95],
    [214, 398, 1.02, 0.24, 0.84],
    [504, 372, 1.12, -0.28, 0.88],
    [254, 184, 0.86, 0.16, 0.78],
    [468, 206, 0.88, -0.2, 0.8],
    [362, 474, 0.82, 0.12, 0.9],
    [142, 514, 0.68, 0.28, 0.75],
    [582, 510, 0.7, -0.28, 0.76],
  ];
  for (const [bx, by, bs, rot, flap] of swarm) {
    drawDetailedButterfly(ctx, bx, by, bs, rot, flap, palette.primary, palette.secondary, palette.accent);
  }
}

/* ─────────────────────────── DOT-MATRIX QUANTIZER CACHE ─────────────────────────── */

interface DotCache {
  count: number;
  gx: Float32Array;
  gy: Float32Array;
  pr: Uint8Array;
  pg: Uint8Array;
  pb: Uint8Array;
  delay: Float32Array;
  sr: Float32Array;
  sa: Float32Array;
  pitch: number;
  /** Pre-rendered atmospheric wispy smoke backdrop (REF_W x REF_ART) */
  smokeCanvas: HTMLCanvasElement;
  /** Crisp settled dot-matrix image for blazing fast post-assembly frames */
  settledCanvas: HTMLCanvasElement;
  /** Twinkling stars */
  stars: Float32Array;
  /** Full-frame falling golden dust */
  dust: Float32Array;
  /** 4-point cross sparkles */
  sparkles: Float32Array;
  /** Drifting fallen petals */
  petals: Float32Array;
}

const cacheMap = new Map<string, DotCache>();

function buildSmokeCanvas(atmo: AtmosphereSpec, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = REF_W;
  c.height = REF_ART;
  const ctx = c.getContext('2d')!;
  const rng = createRng(seed * 97 + 41);

  ctx.fillStyle = atmo.bgTint;
  ctx.fillRect(0, 0, REF_W, REF_ART);

  if (atmo.smokeMode === 'none' || atmo.smokeIntensity <= 0.01) {
    return c;
  }

  // Draw silky soft wispy smoke/nebula ribbons onto a blurred layer
  ctx.save();
  ctx.filter = 'blur(24px)';
  const baseRgb = hexToRgb(atmo.smokeColor);

  if (atmo.smokeMode === 'swirl') {
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2 + rng();
      const sx = 360 + Math.cos(a0) * rand(rng, 140, 260);
      const sy = 360 + Math.sin(a0) * rand(rng, 120, 220);
      const ex = 360 + Math.cos(a0 + 2.2) * rand(rng, 120, 240);
      const ey = 360 + Math.sin(a0 + 2.2) * rand(rng, 100, 220);
      ctx.strokeStyle = `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(atmo.smokeIntensity * rand(rng, 0.28, 0.56)).toFixed(3)})`;
      ctx.lineWidth = rand(rng, 44, 110);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(
        rand(rng, 80, 640),
        rand(rng, 60, 560),
        rand(rng, 80, 640),
        rand(rng, 120, 680),
        ex,
        ey
      );
      ctx.stroke();
    }
  } else if (atmo.smokeMode === 'sides') {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const bx = side < 0 ? rand(rng, 30, 175) : rand(rng, 545, 690);
        ctx.strokeStyle = `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(atmo.smokeIntensity * rand(rng, 0.3, 0.52)).toFixed(3)})`;
        ctx.lineWidth = rand(rng, 36, 78);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, rand(rng, 20, 240));
        ctx.bezierCurveTo(
          bx - side * rand(rng, 40, 110),
          rand(rng, 220, 420),
          bx + side * rand(rng, 30, 90),
          rand(rng, 440, 660),
          bx - side * rand(rng, 10, 60),
          790
        );
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Sharp fine silk wisps layered on top (ref img 1, 2, 4)
  if (atmo.smokeMode === 'swirl' || atmo.smokeMode === 'sides') {
    ctx.save();
    ctx.filter = 'blur(4px)';
    const wispColor = mixColor(atmo.smokeColor, '#ffffff', 0.34);
    for (let i = 0; i < 12; i++) {
      const sx = atmo.smokeMode === 'sides' ? (i % 2 === 0 ? rand(rng, 18, 170) : rand(rng, 550, 702)) : rand(rng, 70, 650);
      ctx.strokeStyle = rgba(wispColor, atmo.smokeIntensity * rand(rng, 0.14, 0.3));
      ctx.lineWidth = rand(rng, 2, 6);
      ctx.beginPath();
      ctx.moveTo(sx, rand(rng, 10, 240));
      ctx.bezierCurveTo(
        sx + rand(rng, -120, 120),
        rand(rng, 200, 420),
        sx + rand(rng, -120, 120),
        rand(rng, 420, 640),
        sx + rand(rng, -90, 90),
        rand(rng, 640, 790)
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // Smooth dark vignette framing outer edges & bottom into code area
  const vig = ctx.createRadialGradient(360, 390, 120, 360, 410, 440);
  vig.addColorStop(0, rgba('#000000', 0));
  vig.addColorStop(1, rgba('#000000', 0.92));
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, REF_W, REF_ART);

  return c;
}

function getDotCache(config: AnimationConfig): DotCache {
  const { template, seed, palette } = config;
  const key = `${template}|${seed}|${palette.primary}|${palette.secondary}|${palette.accent}|${palette.leaf}|${palette.wrap}|${palette.ribbon}|${palette.bgBase}|${palette.bgGlow}`;
  const hit = cacheMap.get(key);
  if (hit) return hit;

  const atmo = getAtmosphere(template, palette);
  const pitch = atmo.dotPitch;

  // Step 1: Render ultra-detailed photorealistic scene to offscreen canvas
  const scene = document.createElement('canvas');
  scene.width = REF_W;
  scene.height = REF_ART;
  const sctx = scene.getContext('2d')!;
  renderSceneToCanvas(sctx, config);
  const srcData = sctx.getImageData(0, 0, REF_W, REF_ART).data;

  // Step 2: Sample into crisp regular LED dot-matrix grid
  const rng = createRng(seed * 257 + 19);
  const gxL: number[] = [];
  const gyL: number[] = [];
  const rL: number[] = [];
  const gL: number[] = [];
  const bL: number[] = [];
  const delL: number[] = [];
  const srL: number[] = [];
  const saL: number[] = [];

  for (let y = 0; y < REF_ART; y += pitch) {
    for (let x = 0; x < REF_W; x += pitch) {
      const idx = (y * REF_W + x) * 4;
      const r = srcData[idx];
      const g = srcData[idx + 1];
      const b = srcData[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 12) continue;

      gxL.push(x);
      gyL.push(y);
      rL.push(Math.min(255, Math.round(r * atmo.dotGain)));
      gL.push(Math.min(255, Math.round(g * atmo.dotGain)));
      bL.push(Math.min(255, Math.round(b * atmo.dotGain)));

      // Graceful radial swirl-in assembly stagger
      const dist = Math.hypot(x - 360, y - 410) / 420;
      delL.push(dist * 1.15 + rng() * 0.45);
      srL.push(rand(rng, 220, 460));
      saL.push(rng() * Math.PI * 2);
    }
  }

  const count = gxL.length;
  const gx = new Float32Array(gxL);
  const gy = new Float32Array(gyL);
  const pr = new Uint8Array(rL);
  const pg = new Uint8Array(gL);
  const pb = new Uint8Array(bL);

  // Step 3: Pre-bake crisp settled dot-matrix canvas (authentic CRT/LED bead look!)
  const settledCanvas = document.createElement('canvas');
  settledCanvas.width = REF_W;
  settledCanvas.height = REF_ART;
  const sc = settledCanvas.getContext('2d')!;
  const dotSize = pitch === 4 ? 2.85 : 2.15;

  for (let i = 0; i < count; i++) {
    const x = gx[i];
    const y = gy[i];
    const r = pr[i];
    const g = pg[i];
    const b = pb[i];
    // Subtle scanline rhythm matching all 7 reference shots
    const rowMod = (Math.floor(y / pitch) & 1) === 0 ? 1 : 1 - atmo.scanlineDepth * 0.34;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const sz = Math.max(1.2, dotSize * (0.62 + 0.52 * Math.sqrt(lum)));

    sc.fillStyle = `rgb(${Math.round(r * rowMod)},${Math.round(g * rowMod)},${Math.round(b * rowMod)})`;
    if (pitch === 4) {
      // Punchy rounded LED bead dot (stargazer lily & tulip refs!)
      sc.beginPath();
      sc.arc(x + pitch * 0.5, y + pitch * 0.5, sz * 0.56, 0, Math.PI * 2);
      sc.fill();
    } else {
      sc.fillRect(x, y, sz, sz);
    }
  }

  // Stars, dust, sparkles, petals arrays
  const sRng = createRng(seed * 709 + 3);
  const stars = new Float32Array(atmo.starCount * 3);
  for (let i = 0; i < atmo.starCount; i++) {
    stars[i * 3] = sRng() * REF_W;
    stars[i * 3 + 1] = sRng() * REF_ART;
    stars[i * 3 + 2] = sRng() * Math.PI * 2;
  }

  const dust = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) {
    dust[i * 3] = sRng();
    dust[i * 3 + 1] = sRng();
    dust[i * 3 + 2] = sRng();
  }

  const sparkles = new Float32Array(atmo.sparkleCount * 4);
  for (let i = 0; i < atmo.sparkleCount; i++) {
    sparkles[i * 4] = rand(sRng, 48, REF_W - 48);
    sparkles[i * 4 + 1] = rand(sRng, 44, REF_ART - 60);
    sparkles[i * 4 + 2] = rand(sRng, 6, 15); // size
    sparkles[i * 4 + 3] = sRng() * Math.PI * 2; // phase
  }

  const petals = new Float32Array(atmo.petalCount * 5);
  for (let i = 0; i < atmo.petalCount; i++) {
    petals[i * 5] = sRng() * REF_W; // start x
    petals[i * 5 + 1] = sRng() * REF_ART; // start y phase
    petals[i * 5 + 2] = rand(sRng, 0.72, 1.35); // scale
    petals[i * 5 + 3] = rand(sRng, 0.4, 1.15); // fall speed
    petals[i * 5 + 4] = sRng() * Math.PI * 2; // rot phase
  }

  const result: DotCache = {
    count,
    gx,
    gy,
    pr,
    pg,
    pb,
    delay: new Float32Array(delL),
    sr: new Float32Array(srL),
    sa: new Float32Array(saL),
    pitch,
    smokeCanvas: buildSmokeCanvas(atmo, seed),
    settledCanvas,
    stars,
    dust,
    sparkles,
    petals,
  };

  if (cacheMap.size > 6) cacheMap.clear();
  cacheMap.set(key, result);
  return result;
}

/* ─────────────────────────── SHARED OFFSCREEN BUFFERS ─────────────────────────── */

let artCanvas: HTMLCanvasElement | null = null;
let artCtx: CanvasRenderingContext2D | null = null;
let swirlCanvas: HTMLCanvasElement | null = null;
let swirlCtx: CanvasRenderingContext2D | null = null;
let swirlImgData: ImageData | null = null;
let bloomSmallCanvas: HTMLCanvasElement | null = null;
let bloomSmallCtx: CanvasRenderingContext2D | null = null;
let bloomBlurCanvas: HTMLCanvasElement | null = null;
let bloomBlurCtx: CanvasRenderingContext2D | null = null;

function ensureBuffers() {
  if (!artCanvas) {
    artCanvas = document.createElement('canvas');
    artCanvas.width = REF_W;
    artCanvas.height = REF_ART;
    artCtx = artCanvas.getContext('2d')!;
  }
  if (!swirlCanvas) {
    swirlCanvas = document.createElement('canvas');
    swirlCanvas.width = REF_W;
    swirlCanvas.height = REF_ART;
    swirlCtx = swirlCanvas.getContext('2d')!;
    swirlImgData = swirlCtx.createImageData(REF_W, REF_ART);
  }
  if (!bloomSmallCanvas) {
    bloomSmallCanvas = document.createElement('canvas');
    bloomSmallCanvas.width = REF_W >> 2;
    bloomSmallCanvas.height = REF_ART >> 2;
    bloomSmallCtx = bloomSmallCanvas.getContext('2d')!;
  }
  if (!bloomBlurCanvas) {
    bloomBlurCanvas = document.createElement('canvas');
    bloomBlurCanvas.width = REF_W >> 2;
    bloomBlurCanvas.height = REF_ART >> 2;
    bloomBlurCtx = bloomBlurCanvas.getContext('2d')!;
  }
}

/* ─────────────────────────── CINEMATIC OVERLAY HELPERS ─────────────────────────── */

function drawCrossSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number
) {
  if (alpha < 0.04) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(size * 0.14, -size * 0.14, size, 0);
  ctx.quadraticCurveTo(size * 0.14, size * 0.14, 0, size);
  ctx.quadraticCurveTo(-size * 0.14, size * 0.14, -size, 0);
  ctx.quadraticCurveTo(-size * 0.14, -size * 0.14, 0, -size);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDriftingPetal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  rot: number,
  color: string,
  shadowColor: string,
  style: AtmosphereSpec['petalStyle']
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);

  const g = ctx.createLinearGradient(-8, -8, 8, 8);
  g.addColorStop(0, mixColor(color, '#ffffff', 0.45));
  g.addColorStop(0.65, color);
  g.addColorStop(1, shadowColor);
  ctx.fillStyle = g;

  ctx.beginPath();
  if (style === 'daisy') {
    ctx.ellipse(0, 0, 11, 4.2, 0, 0, Math.PI * 2);
  } else if (style === 'sakura') {
    ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-9, 1, -8, -8, -3, -9);
    ctx.lineTo(0, -6);
    ctx.lineTo(3, -9);
    ctx.bezierCurveTo(8, -8, 9, 1, 0, 6);
  } else if (style === 'tulip') {
    ctx.moveTo(0, 9);
    ctx.bezierCurveTo(-10, 4, -9, -8, 0, -10);
    ctx.bezierCurveTo(9, -8, 10, 4, 0, 9);
  } else {
    ctx.ellipse(0, 0, 8, 5, 0, 0, Math.PI * 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawVolumetricRays(
  ctx: CanvasRenderingContext2D,
  color: string,
  intensity: number,
  now: number
) {
  if (intensity <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.filter = 'blur(16px)';
  for (let i = 0; i < 4; i++) {
    const bx = -40 + i * 115 + Math.sin(now * 0.25 + i) * 14;
    const rg = ctx.createLinearGradient(bx, 0, bx + 260, 720);
    rg.addColorStop(0, rgba(color, intensity * 0.62));
    rg.addColorStop(0.65, rgba(color, intensity * 0.18));
    rg.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(bx, 0);
    ctx.lineTo(bx + 54, 0);
    ctx.lineTo(bx + 340, 760);
    ctx.lineTo(bx + 210, 760);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/* ─────────────────────────── PUBLIC FRAME RENDERER ─────────────────────────── */

export function renderDotMatrixArtFrame(
  targetCtx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW: number,
  targetH: number,
  sourceCodeForScroll: string
) {
  ensureBuffers();
  const cache = getDotCache(config);
  const atmo = getAtmosphere(config.template, config.palette);
  const now = Math.max(0, seconds) * config.speed;
  const showCodeScroll = config.showCodeScroll !== false;
  const masterFade = smooth(0, 0.85, now);

  const actx = artCtx!;
  actx.clearRect(0, 0, REF_W, REF_ART);

  // 1. Silky wispy smoke / nebula backdrop
  actx.drawImage(cache.smokeCanvas, 0, 0, REF_W, REF_ART);

  // 2. Diagonal warm volumetric light rays (matching tulip/dome/peony refs)
  if (config.showRays && atmo.rayIntensity > 0) {
    drawVolumetricRays(actx, atmo.rayColor, atmo.rayIntensity, now);
  }

  // 3. Twinkling stars behind subject
  const stars = cache.stars;
  for (let i = 0; i < atmo.starCount; i++) {
    const sx = stars[i * 3];
    const sy = stars[i * 3 + 1];
    const ph = stars[i * 3 + 2];
    const tw = 0.25 + 0.75 * Math.abs(Math.sin(now * 2.4 + ph));
    actx.fillStyle = `rgba(225,232,255,${(tw * 0.55).toFixed(3)})`;
    actx.fillRect(sx, sy, 1.5, 1.5);
  }

  // 4. Dot-Matrix Subject — spiral swirl assembly (0–3.6s) → razor-sharp locked dot-matrix!
  const assemblyDone = now >= 3.7;
  const gentleY = 3.5 * Math.sin(now * 1.15) * smooth(3.4, 5.2, now);
  const gentleX = 1.8 * Math.cos(now * 0.85) * smooth(3.4, 5.2, now);

  if (!assemblyDone) {
    // Fast ImageData pixel swirl convergence into exact dot-matrix positions
    const img = swirlImgData!;
    const d = img.data;
    d.fill(0);
    const cnt = cache.count;
    const gx = cache.gx;
    const gy = cache.gy;
    const pr = cache.pr;
    const pg = cache.pg;
    const pb = cache.pb;
    const del = cache.delay;
    const sr = cache.sr;
    const sa = cache.sa;
    const pSz = cache.pitch >= 4 ? 2 : 2;

    for (let i = 0; i < cnt; i++) {
      const e = smooth(0, 1, (now - del[i] + 1.15) / 1.95);
      if (e <= 0.01) continue;
      let x = gx[i];
      let y = gy[i];
      if (e < 0.999) {
        const ang = sa[i] + now * 0.92;
        const swx = Math.cos(ang) * sr[i] + 360;
        const swy = Math.sin(ang) * sr[i] * 0.75 + 408;
        x = swx + (x - swx) * e;
        y = swy + (y - swy) * e;
      }
      const xi = x | 0;
      const yi = y | 0;
      if (xi < 1 || xi >= REF_W - pSz || yi < 1 || yi >= REF_ART - pSz) continue;
      const m = (0.34 + 0.66 * e) * masterFade;
      const rr = Math.min(255, (pr[i] * m) | 0);
      const gg = Math.min(255, (pg[i] * m) | 0);
      const bb = Math.min(255, (pb[i] * m) | 0);
      for (let oy = 0; oy < pSz; oy++) {
        for (let ox = 0; ox < pSz; ox++) {
          const p = ((yi + oy) * REF_W + (xi + ox)) * 4;
          d[p] = Math.min(255, d[p] + rr);
          d[p + 1] = Math.min(255, d[p + 1] + gg);
          d[p + 2] = Math.min(255, d[p + 2] + bb);
          d[p + 3] = 255;
        }
      }
    }
    actx.save();
    actx.globalCompositeOperation = 'lighter';
    swirlCtx!.putImageData(img, 0, 0);
    actx.drawImage(swirlCanvas!, 0, 0);
    actx.restore();
  } else {
    actx.save();
    actx.globalAlpha = masterFade;
    actx.drawImage(cache.settledCanvas, gentleX, gentleY);

    // Subtle diagonal specular shine sweep across settled dot-matrix
    if (now > 4.6) {
      const sp = ((now - 4.6) % 5.2) * 320 - 160;
      actx.globalCompositeOperation = 'lighter';
      const shine = actx.createLinearGradient(sp - 80, sp - 80, sp + 80, sp + 80);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, rgba(config.palette.accent, 0.16));
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      actx.fillStyle = shine;
      actx.fillRect(0, 0, REF_W, REF_ART);
    }
    actx.restore();
  }

  // 5. Drifting fallen petals around the bouquet
  if (atmo.petalStyle !== 'none' && atmo.petalCount > 0) {
    const pet = cache.petals;
    const pFade = smooth(1.2, 2.8, now);
    if (pFade > 0.02) {
      actx.save();
      actx.globalAlpha = pFade * 0.92;
      for (let i = 0; i < atmo.petalCount; i++) {
        const px0 = pet[i * 5];
        const py0 = pet[i * 5 + 1];
        const sc = pet[i * 5 + 2];
        const spd = pet[i * 5 + 3];
        const ph = pet[i * 5 + 4];
        const py = (py0 + now * 42 * spd) % (REF_ART + 40) - 20;
        const px = px0 + Math.sin(now * 1.4 * spd + ph) * 26;
        const rot = ph + now * 0.9 * spd;
        drawDriftingPetal(actx, px, py, sc, rot, atmo.petalColor, atmo.petalShadow, atmo.petalStyle);
      }
      actx.restore();
    }
  }

  // 6. Crisp 4-point cross-star sparkles (+)
  const spk = cache.sparkles;
  const sFade = smooth(0.8, 2.2, now);
  for (let i = 0; i < atmo.sparkleCount; i++) {
    const sx = spk[i * 4];
    const sy = spk[i * 4 + 1];
    const sz = spk[i * 4 + 2];
    const ph = spk[i * 4 + 3];
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(now * 2.2 + ph), 2);
    drawCrossSparkle(actx, sx, sy, sz * (0.65 + 0.45 * pulse), atmo.sparkleColor, pulse * sFade * 0.9);
  }

  // 7. Dual-pass cinematic Bloom halo (matches butterfly script magic!)
  if (config.showGlow && bloomSmallCtx && bloomBlurCtx && bloomSmallCanvas && bloomBlurCanvas) {
    const sw = bloomSmallCanvas.width;
    const sh = bloomSmallCanvas.height;
    bloomSmallCtx.clearRect(0, 0, sw, sh);
    bloomSmallCtx.drawImage(artCanvas!, 0, 0, sw, sh);

    actx.save();
    actx.globalCompositeOperation = 'lighter';

    bloomBlurCtx.clearRect(0, 0, sw, sh);
    bloomBlurCtx.filter = 'blur(2.5px)';
    bloomBlurCtx.drawImage(bloomSmallCanvas, 0, 0);
    bloomBlurCtx.filter = 'none';
    actx.globalAlpha = 0.34;
    actx.drawImage(bloomBlurCanvas, 0, 0, REF_W, REF_ART);

    bloomBlurCtx.clearRect(0, 0, sw, sh);
    bloomBlurCtx.filter = 'blur(9px)';
    bloomBlurCtx.drawImage(bloomSmallCanvas, 0, 0);
    bloomBlurCtx.filter = 'none';
    actx.globalAlpha = 0.32;
    actx.drawImage(bloomBlurCanvas, 0, 0, REF_W, REF_ART);

    actx.restore();
  }

  // 8. Smooth black bottom fade into code scroll area
  if (showCodeScroll) {
    const fadeG = actx.createLinearGradient(0, REF_ART - 96, 0, REF_ART);
    fadeG.addColorStop(0, 'rgba(0,0,0,0)');
    fadeG.addColorStop(1, '#04050c');
    actx.fillStyle = fadeG;
    actx.fillRect(0, REF_ART - 96, REF_W, 96);
  }

  // 9. Paint final frame onto targetCtx + FULL-FRAME falling golden dust (y = 0..1280)
  targetCtx.save();
  targetCtx.fillStyle = '#04050c';
  targetCtx.fillRect(0, 0, targetW, targetH);

  const dustFade = smooth(0, 1.2, now);
  const dust = cache.dust;
  const dustLimit = Math.min(900, Math.round((config.particleCount / 84) * 900));
  const dustRgb = hexToRgb(atmo.dustColor);

  if (showCodeScroll) {
    const fitScale = Math.min(targetW / REF_W, targetH / REF_H);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;

    targetCtx.save();
    targetCtx.translate(ox, oy);
    targetCtx.scale(fitScale, fitScale);

    targetCtx.drawImage(artCanvas!, 0, 0, REF_W, REF_ART);

    // Code scroll panel matching butterfly.mp4
    targetCtx.fillStyle = '#04050c';
    targetCtx.fillRect(0, REF_ART, REF_W, REF_H - REF_ART);

    const nameLabel = config.signature.trim() || 'ahm3d.dev';
    targetCtx.font = '400 13.5px "JetBrains Mono", monospace';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    targetCtx.fillStyle = 'rgb(175, 190, 215)';
    targetCtx.fillText(nameLabel, 20, 830);

    if (config.titleText.trim()) {
      const ta = smooth(2.0, 3.4, now);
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

    // Live-typing ASCII source code scroll (last 20 lines)
    const rawLines = sourceCodeForScroll
      .split(/\r?\n/)
      .map((line, i) => `${String(i + 1).padStart(4, ' ')}  ${line}`.slice(0, 76));
    const asciiLines = rawLines.filter((l) => /^[\x00-\x7F]*$/.test(l));
    const totalChars = asciiLines.reduce((sum, l) => sum + l.length, 0);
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

    // Continuous falling golden dust spanning FULL video height y = 0..1280 from top!
    if (dustFade > 0.005) {
      for (let i = 0; i < dustLimit; i++) {
        const speedMul = 0.72 + dust[i * 3 + 2] * 0.56;
        const life = (dust[i * 3] + now * 0.14 * speedMul) % 1;
        const dx = dust[i * 3 + 1] * REF_W + Math.sin(life * 10 + dust[i * 3 + 2] * 6) * 20;
        const dy = life * REF_H;
        const alpha = Math.sin(life * Math.PI) * dustFade * atmo.dustAlpha;
        if (alpha > 0.025) {
          targetCtx.fillStyle = `rgba(${dustRgb.r},${dustRgb.g},${dustRgb.b},${alpha.toFixed(3)})`;
          const sz = 1.6 + (dust[i * 3 + 2] > 0.7 ? 1.2 : 0);
          targetCtx.fillRect(dx, dy, sz, sz);
        }
      }
    }

    targetCtx.restore();
  } else {
    const fitScale = Math.min(targetW / REF_W, targetH / REF_ART);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;
    targetCtx.drawImage(artCanvas!, ox, oy, REF_W * fitScale, REF_ART * fitScale);

    if (dustFade > 0.005) {
      for (let i = 0; i < dustLimit; i++) {
        const speedMul = 0.72 + dust[i * 3 + 2] * 0.56;
        const life = (dust[i * 3] + now * 0.14 * speedMul) % 1;
        const dx = ox + (dust[i * 3 + 1] * REF_W + Math.sin(life * 10 + dust[i * 3 + 2] * 6) * 20) * fitScale;
        const dy = oy + life * REF_ART * fitScale;
        const alpha = Math.sin(life * Math.PI) * dustFade * atmo.dustAlpha;
        if (alpha > 0.025) {
          targetCtx.fillStyle = `rgba(${dustRgb.r},${dustRgb.g},${dustRgb.b},${alpha.toFixed(3)})`;
          const sz = (1.6 + (dust[i * 3 + 2] > 0.7 ? 1.2 : 0)) * fitScale;
          targetCtx.fillRect(dx, dy, sz, sz);
        }
      }
    }

    if (config.titleText.trim()) {
      const ta = smooth(2.0, 3.4, now);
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
      targetCtx.fillStyle = 'rgba(235, 235, 240, 0.85)';
      targetCtx.fillText(config.signature.trim(), targetW / 2, targetH - Math.max(26, targetH * 0.045));
      targetCtx.restore();
    }
  }

  targetCtx.restore();
}
