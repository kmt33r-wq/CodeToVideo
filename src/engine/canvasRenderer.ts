import type { AnimationConfig, PaletteConfig } from '../types/studio';
import {
  clamp,
  createRng,
  ease,
  easeInOutSine,
  easeOutCubic,
  mixColor,
  randRange,
  rgba,
  shadeColor,
} from './math';
import { renderParticleButterflyFrame } from './particleButterfly';
import { renderWebGLButterflyFrame } from './webglButterfly';
import { renderWebGLSceneFrame } from './webglSceneEngine';
import { buildWebGLTemplateScene } from './webglTemplates';
import { renderDotMatrixArtFrame } from './dotMatrixArt';
import { canRenderWithDiamondEngine, renderDiamondFrame } from './diamondScenes';

const REF_W = 576;
const REF_H = 1024;
let cachedMoonCanvas: HTMLCanvasElement | null = null;

interface Particle {
  x: number;
  y: number;
  speed: number;
  drift: number;
  size: number;
  phase: number;
  colorIndex: number;
  upward: boolean;
}

const particleCache = new Map<string, Particle[]>();

function getParticles(seed: number, count: number, template: string): Particle[] {
  const key = `${seed}-${count}-${template}`;
  const existing = particleCache.get(key);
  if (existing) return existing;

  const rng = createRng(seed);
  const upward = template === 'butterfly' || template === 'lantern' || template === 'sunflower';
  const items: Particle[] = [];
  for (let i = 0; i < count; i++) {
    items.push({
      x: randRange(rng, 20, REF_W - 20),
      y: randRange(rng, -REF_H, REF_H),
      speed: upward ? randRange(rng, 18, 52) : randRange(rng, 35, 105),
      drift: randRange(rng, -24, 24),
      size: upward ? randRange(rng, 1.8, 4.4) : randRange(rng, 2.2, 5.6),
      phase: randRange(rng, 0, Math.PI * 2),
      colorIndex: Math.floor(rng() * 3),
      upward,
    });
  }
  if (particleCache.size > 40) {
    particleCache.clear();
  }
  particleCache.set(key, items);
  return items;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: PaletteConfig
) {
  ctx.fillStyle = palette.bgBase;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.42;
  const radius = Math.max(w * 0.68, h * 0.54);
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, rgba(palette.bgGlow, 0.95));
  grad.addColorStop(0.55, rgba(mixColor(palette.bgGlow, palette.bgBase, 0.6), 0.7));
  grad.addColorStop(1, rgba(palette.bgBase, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawLightRays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sec: number,
  palette: PaletteConfig
) {
  ctx.save();
  ctx.filter = `blur(${Math.max(10, Math.round(w * 0.032))}px)`;
  const rayColor = mixColor(palette.accent, '#ffb77f', 0.55);
  for (let i = 0; i < 5; i++) {
    const baseX = (80 + i * 105 + Math.sin(sec * 0.25 + i) * 10) * (w / REF_W);
    const topW = 14 * (w / REF_W);
    const shiftX = 140 * (w / REF_W);
    const spread = 46 * (w / REF_W);
    const rayH = h * 0.78;
    const grad = ctx.createLinearGradient(baseX, 0, baseX + shiftX, rayH);
    grad.addColorStop(0, rgba(rayColor, 0.045));
    grad.addColorStop(0.7, rgba(rayColor, 0.025));
    grad.addColorStop(1, rgba(rayColor, 0));

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX, 0);
    ctx.lineTo(baseX + topW, 0);
    ctx.lineTo(baseX + shiftX + spread, rayH);
    ctx.lineTo(baseX + shiftX, rayH);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fill: string,
  outline?: string,
  width = 1
) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawEllipse(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fill?: string,
  outline?: string,
  width = 1
) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.abs(x2 - x1) / 2;
  const ry = Math.abs(y2 - y1) / 2;
  if (rx <= 0.05 || ry <= 0.05) return;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  leafColor: string
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / length;
  const ny = dx / length;
  const pts: Array<[number, number]> = [
    [x1, y1],
    [x1 + dx * 0.28 + nx * width, y1 + dy * 0.28 + ny * width],
    [x1 + dx * 0.72 + nx * width * 0.55, y1 + dy * 0.72 + ny * width * 0.55],
    [x2, y2],
    [x1 + dx * 0.62 - nx * width * 0.6, y1 + dy * 0.62 - ny * width * 0.6],
    [x1 + dx * 0.25 - nx * width, y1 + dy * 0.25 - ny * width],
  ];
  drawPolygon(ctx, pts, leafColor, shadeColor(leafColor, 0.55), 1.1);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = shadeColor(leafColor, 1.38);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawStemAndLeaves(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  reveal: number,
  leafColor: string,
  baseY = 720
) {
  const tipY = y + 38 * scale;
  const endY = baseY - (baseY - tipY) * reveal;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x - 5 * scale, endY);
  ctx.strokeStyle = shadeColor(leafColor, 1.1);
  ctx.lineWidth = Math.max(1.5, 5 * scale);
  ctx.lineCap = 'round';
  ctx.stroke();

  const leafSpecs: Array<[number, number, number, number, number]> = [
    [x - 2, 665, x - 75 * scale, 570, 22 * scale],
    [x - 2, 625, x + 70 * scale, 535, 19 * scale],
    [x - 3, 685, x + 48 * scale, 615, 15 * scale],
  ];
  for (const [lx, ly, ex, ey, wid] of leafSpecs) {
    if (reveal > 0.38) {
      const local = ease((reveal - 0.38) / 0.48);
      drawLeaf(
        ctx,
        lx,
        ly,
        lx + (ex - lx) * local,
        ly + (ey - ly) * local,
        wid * local,
        leafColor
      );
    }
  }
}

function drawWrapping(
  ctx: CanvasRenderingContext2D,
  reveal: number,
  palette: PaletteConfig
) {
  if (reveal <= 0) return;
  const t = ease(reveal);
  const lerpPts = (pts: Array<[number, number]>): Array<[number, number]> =>
    pts.map(([x, y]) => [286 + (x - 286) * t, 690 + (y - 690) * t]);

  const left: Array<[number, number]> = [
    [286, 690],
    [142, 565],
    [165, 735],
    [244, 855],
    [286, 880],
  ];
  const right: Array<[number, number]> = [
    [290, 690],
    [434, 565],
    [411, 735],
    [332, 855],
    [290, 880],
  ];

  const wrapDark = rgba(shadeColor(palette.wrap, 0.96), 0.96);
  const wrapLight = rgba(shadeColor(palette.wrap, 1.18), 0.96);
  const wrapEdge = shadeColor(palette.wrap, 1.38);

  drawPolygon(ctx, lerpPts(left), wrapDark, wrapEdge, 2.4);
  drawPolygon(ctx, lerpPts(right), wrapLight, shadeColor(palette.wrap, 1.48), 2.4);

  // Inner creases
  ctx.save();
  ctx.globalAlpha = t;
  ctx.beginPath();
  ctx.moveTo(286, 704);
  ctx.lineTo(220, 823);
  ctx.lineTo(266, 866);
  ctx.strokeStyle = rgba(shadeColor(palette.wrap, 1.55), 0.72);
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(291, 704);
  ctx.lineTo(355, 823);
  ctx.lineTo(310, 866);
  ctx.strokeStyle = rgba(shadeColor(palette.wrap, 0.65), 0.75);
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Bottom gathered paper cone
  drawPolygon(
    ctx,
    [
      [247, 820],
      [329, 820],
      [311, 930],
      [265, 930],
    ],
    shadeColor(palette.wrap, 0.88),
    wrapEdge,
    2
  );
  ctx.restore();
}

function drawBow(
  ctx: CanvasRenderingContext2D,
  reveal: number,
  palette: PaletteConfig
) {
  if (reveal <= 0) return;
  const t = ease(reveal);
  const rMain = palette.ribbon;
  const rDark = shadeColor(rMain, 0.82);
  const rLight = shadeColor(rMain, 1.2);
  const rEdge = shadeColor(rMain, 1.52);

  ctx.save();
  ctx.translate(288, 845);
  ctx.scale(0.86 + 0.14 * t, 0.86 + 0.14 * t);
  ctx.translate(-288, -845);
  ctx.globalAlpha = t;

  // Loops
  drawEllipse(ctx, 205, 820, 282, 868, rDark, rEdge, 2.5);
  drawEllipse(ctx, 294, 820, 371, 868, rMain, rEdge, 2.5);

  // Tails
  drawPolygon(
    ctx,
    [
      [278, 840],
      [240, 915],
      [263, 922],
      [294, 851],
    ],
    rMain,
    rEdge,
    2
  );
  drawPolygon(
    ctx,
    [
      [298, 842],
      [340, 915],
      [317, 924],
      [285, 851],
    ],
    rDark,
    rEdge,
    2
  );

  // Knot
  drawEllipse(ctx, 267, 826, 310, 866, rLight, shadeColor(rMain, 1.65), 2.5);
  drawEllipse(ctx, 279, 835, 298, 856, shadeColor(rMain, 0.72));

  // Satin highlights
  ctx.strokeStyle = rgba(shadeColor(rMain, 1.75), 0.85);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(244, 843, 33, 19, 0, Math.PI * 1.06, Math.PI * 1.66);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(332, 843, 32, 19, 0, Math.PI * 1.22, Math.PI * 1.9);
  ctx.stroke();

  ctx.restore();
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sec: number,
  config: AnimationConfig,
  alpha: number
) {
  const particles = getParticles(config.seed, config.particleCount, config.template);
  const { palette } = config;
  const colors = [palette.secondary, palette.primary, palette.accent];
  const scaleX = w / REF_W;
  const scaleY = h / REF_H;
  const scaleMin = Math.min(scaleX, scaleY);

  for (const p of particles) {
    let ry: number;
    if (p.upward) {
      ry = REF_H + 50 - (((p.y + sec * p.speed + REF_H * 2) % (REF_H + 100)));
    } else {
      ry = ((p.y + sec * p.speed + REF_H * 2) % (REF_H + 100)) - 50;
    }
    const rx = p.x + Math.sin(sec * (p.upward ? 1.15 : 1.8) + p.phase) * p.drift;
    const x = rx * scaleX;
    const y = ry * scaleY;
    const r = p.size * scaleMin;
    const color = colors[p.colorIndex % colors.length];

    if (p.upward) {
      const flicker = 0.45 + 0.55 * Math.sin(sec * 2.6 + p.phase);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
      grad.addColorStop(0, rgba(palette.accent, 0.9 * alpha * flicker));
      grad.addColorStop(0.4, rgba(color, 0.5 * alpha * flicker));
      grad.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const rot = sec * 2.3 + p.phase;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = rot + (k * Math.PI * 2) / 8;
        const rr = r * (k % 2 === 0 ? 1 : 0.55);
        const px = x + Math.cos(a) * rr * 1.7;
        const py = y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = rgba(color, 0.74 * alpha);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.55, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = rgba(palette.accent, 0.32 * alpha);
      ctx.fill();
    }
  }
}

/* ───────────────────────── TEMPLATE 1: TULIP BOUQUET ───────────────────────── */
function drawTulipHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  reveal: number,
  palette: PaletteConfig
) {
  if (reveal <= 0) return;
  const s = size * reveal;
  const darkBase = shadeColor(palette.primary, 0.65);
  const sideDark = shadeColor(palette.primary, 0.92);
  const midPetal = mixColor(palette.primary, palette.secondary, 0.55);

  // Stem connecting to paper opening
  ctx.beginPath();
  ctx.moveTo(cx, 720);
  ctx.lineTo(cx - 3 * s, cy + 28 * s);
  ctx.strokeStyle = shadeColor(palette.leaf, 1.18);
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Outer silhouette
  drawEllipse(ctx, cx - 29 * s, cy - 25 * s, cx + 29 * s, cy + 34 * s, darkBase);
  // Overlapping curved petals
  drawEllipse(ctx, cx - 23 * s, cy - 23 * s, cx + 2 * s, cy + 31 * s, palette.primary);
  drawEllipse(ctx, cx - 8 * s, cy - 32 * s, cx + 19 * s, cy + 30 * s, palette.secondary);
  drawEllipse(ctx, cx + 3 * s, cy - 24 * s, cx + 29 * s, cy + 31 * s, sideDark);
  drawEllipse(ctx, cx - 14 * s, cy - 16 * s, cx + 14 * s, cy + 32 * s, midPetal);

  // Soft highlight
  drawEllipse(
    ctx,
    cx - 9 * s,
    cy - 22 * s,
    cx - 1 * s,
    cy + 12 * s,
    rgba(palette.accent, 0.45)
  );
  // Top petal crease
  ctx.beginPath();
  ctx.ellipse(
    cx + 0.5 * s,
    cy + 2.5 * s,
    23.5 * s,
    28.5 * s,
    0,
    (195 * Math.PI) / 180,
    (330 * Math.PI) / 180
  );
  ctx.strokeStyle = rgba(palette.accent, 0.68);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.stroke();
}

/* ───────────────────────── TEMPLATE 2: CRIMSON ROSE ───────────────────────── */
function drawRoseHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  reveal: number,
  palette: PaletteConfig,
  index: number,
  sec: number
) {
  if (reveal <= 0) return;
  const sway = Math.sin(sec * 0.9 + index * 0.7) * 2.2;
  const x = cx + sway;
  const y = cy;
  const r = 34 * size * reveal;

  // Stem
  ctx.beginPath();
  ctx.moveTo(cx, 720);
  ctx.quadraticCurveTo(cx + (cx - 288) * 0.14, (720 + y) * 0.55, x, y + r * 0.4);
  ctx.strokeStyle = shadeColor(palette.leaf, 1.1);
  ctx.lineWidth = Math.max(2, 4.2 * size * reveal);
  ctx.stroke();

  // Outer sepal tips
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + index * 0.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.78, r * 0.34, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fillStyle = shadeColor(palette.leaf, 0.92);
    ctx.fill();
    ctx.restore();
  }

  // Layered spiral rose petals (outer -> inner)
  const layers = [
    { count: 6, dist: 0.46, rw: 0.58, rh: 0.48, color: shadeColor(palette.primary, 0.65) },
    { count: 6, dist: 0.34, rw: 0.48, rh: 0.4, color: palette.primary },
    { count: 5, dist: 0.24, rw: 0.38, rh: 0.32, color: mixColor(palette.primary, palette.secondary, 0.52) },
    { count: 4, dist: 0.14, rw: 0.28, rh: 0.24, color: palette.secondary },
    { count: 3, dist: 0.06, rw: 0.19, rh: 0.16, color: shadeColor(palette.secondary, 1.18) },
  ];

  layers.forEach((layer, li) => {
    for (let i = 0; i < layer.count; i++) {
      const a = (i * Math.PI * 2) / layer.count + li * 0.58 + index * 0.3;
      const px = x + Math.cos(a) * r * layer.dist;
      const py = y + Math.sin(a) * r * layer.dist;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * layer.rw, r * layer.rh, 0, 0, Math.PI * 2);
      ctx.fillStyle = layer.color;
      ctx.fill();
      ctx.strokeStyle = rgba(palette.accent, li < 2 ? 0.18 : 0.38);
      ctx.lineWidth = Math.max(0.7, 1.1 * size);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * layer.rw, r * layer.rh, 0, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.restore();
    }
  });

  // Soft velvet center bud
  ctx.beginPath();
  ctx.arc(x, y, r * 0.13, 0, Math.PI * 2);
  ctx.fillStyle = shadeColor(palette.primary, 0.45);
  ctx.fill();
}

/* ───────────────────────── TEMPLATE 3: GOLDEN SUNFLOWER ───────────────────────── */
function drawSunflowerHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  reveal: number,
  palette: PaletteConfig,
  index: number,
  sec: number
) {
  if (reveal <= 0) return;
  const sway = Math.sin(sec * 0.8 + index) * 2;
  const x = cx + sway;
  const y = cy;
  const r = 48 * size * reveal;

  // Stem
  ctx.beginPath();
  ctx.moveTo(cx, 720);
  ctx.lineTo(x, y + r * 0.25);
  ctx.strokeStyle = shadeColor(palette.leaf, 1.1);
  ctx.lineWidth = Math.max(2, 6 * size * reveal);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Back petal ring
  const backCount = 16;
  for (let i = 0; i < backCount; i++) {
    const a = (i * Math.PI * 2) / backCount + sec * 0.03 + index * 0.2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.72, r * 0.16, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fillStyle = shadeColor(palette.primary, 0.86);
    ctx.fill();
    ctx.restore();
  }

  // Front luminous petal ring
  const frontCount = 16;
  for (let i = 0; i < frontCount; i++) {
    const a = (i * Math.PI * 2) / frontCount + Math.PI / frontCount + sec * 0.03 + index * 0.2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const pg = ctx.createLinearGradient(0, -r * 0.3, 0, -r * 1.1);
    pg.addColorStop(0, palette.primary);
    pg.addColorStop(0.65, palette.secondary);
    pg.addColorStop(1, palette.accent);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.32);
    ctx.quadraticCurveTo(r * 0.22, -r * 0.68, 0, -r * 1.08);
    ctx.quadraticCurveTo(-r * 0.22, -r * 0.68, 0, -r * 0.32);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.restore();
  }

  // Seed disc
  const discR = r * 0.42;
  const discGrad = ctx.createRadialGradient(x - discR * 0.15, y - discR * 0.15, 0, x, y, discR);
  discGrad.addColorStop(0, '#5a3921');
  discGrad.addColorStop(0.65, '#3b2413');
  discGrad.addColorStop(1, '#24140a');
  ctx.beginPath();
  ctx.arc(x, y, discR, 0, Math.PI * 2);
  ctx.fillStyle = discGrad;
  ctx.fill();

  // Golden Fibonacci seed dots
  const goldenAngle = 2.399963229728653;
  const seedCount = 46;
  for (let i = 1; i <= seedCount; i++) {
    const sr = Math.sqrt(i / seedCount) * (discR * 0.88);
    const theta = i * goldenAngle;
    const sx = x + Math.cos(theta) * sr;
    const sy = y + Math.sin(theta) * sr;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(1, 1.8 * size * reveal), 0, Math.PI * 2);
    ctx.fillStyle = rgba(palette.secondary, i % 3 === 0 ? 0.68 : 0.32);
    ctx.fill();
  }
}

/* ───────────────────────── TEMPLATE 4: FLORAL HEART ───────────────────────── */
function renderFloralHeart(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  sec: number
) {
  const { palette, nodes } = config;
  const vineReveal = ease(sec / 2.2);

  // Subtle glowing heart outline
  ctx.save();
  ctx.beginPath();
  const totalPts = Math.floor(120 * vineReveal);
  for (let i = 0; i <= totalPts; i++) {
    const t = (i / 120) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3) * 11.2 + 288;
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 11.2 + 470;
    if (i === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.strokeStyle = rgba(palette.leaf, 0.9);
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  if (config.showGlow && sec > 1.8) {
    const pulse = (Math.sin(sec * 1.6) + 1) / 2;
    ctx.strokeStyle = rgba(palette.accent, 0.14 + 0.1 * pulse);
    ctx.lineWidth = 18;
    ctx.filter = 'blur(12px)';
    ctx.stroke();
  }
  ctx.restore();

  // Small leaves along heart perimeter
  nodes.forEach((node, i) => {
    const leafRev = ease((sec - 0.6 - i * 0.06) / 0.55);
    if (leafRev <= 0) return;
    const ang = (node.rotation ?? 0) + (i % 2 === 0 ? 0.9 : -0.9);
    const len = 32 * node.size * leafRev;
    drawLeaf(
      ctx,
      node.x,
      node.y,
      node.x + Math.cos(ang) * len,
      node.y + Math.sin(ang) * len,
      11 * node.size * leafRev,
      palette.leaf
    );
  });

  // Layered blossoms along heart
  nodes.forEach((node, i) => {
    const rev = ease((sec - 0.9 - i * 0.08) / 0.65);
    if (rev <= 0) return;
    const x = node.x;
    const y = node.y;
    const r = 27 * node.size * rev;
    const count = i % 2 === 0 ? 6 : 5;
    for (let k = 0; k < count; k++) {
      const a = (k * Math.PI * 2) / count + sec * 0.05 + i;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.45, r * 0.36, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fillStyle = k % 2 === 0 ? palette.primary : palette.secondary;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(x, y, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();
  });

  // Soft ribbon bow below heart tip
  const bowRev = ease((sec - 2.6) / 0.9);
  if (bowRev > 0) {
    ctx.save();
    ctx.translate(0, -165);
    drawBow(ctx, bowRev, palette);
    ctx.restore();
  }
}

/* ───────────────────────── TEMPLATE 5: CRESCENT & LANTERNS ───────────────────────── */
function renderCrescentLanterns(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  sec: number
) {
  const { palette, nodes, seed } = config;
  const rng = createRng(seed + 91);

  // Twinkling starfield
  const starFade = ease(sec / 1.5);
  for (let i = 0; i < 65; i++) {
    const sx = randRange(rng, 24, REF_W - 24);
    const sy = randRange(rng, 36, 760);
    const sr = randRange(rng, 0.8, 2.3);
    const phase = randRange(rng, 0, Math.PI * 2);
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(sec * 1.4 + phase));
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle = rgba(palette.accent, twinkle * starFade * 0.9);
    ctx.fill();
  }

  // Crescent Moon
  const moonRev = easeOutCubic(sec / 1.6);
  if (moonRev > 0) {
    const mx = 288;
    const my = 278 - (1 - moonRev) * 35;
    const mr = 94 * (0.85 + 0.15 * moonRev);

    ctx.save();
    ctx.globalAlpha = moonRev;
    if (config.showGlow) {
      const mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 2.1);
      mg.addColorStop(0, rgba(palette.secondary, 0.28));
      mg.addColorStop(0.55, rgba(palette.primary, 0.08));
      mg.addColorStop(1, rgba(palette.primary, 0));
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, mr * 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Razor-sharp crescent carved with a cached offscreen canvas cutout
    if (!cachedMoonCanvas) {
      cachedMoonCanvas = document.createElement('canvas');
    }
    const moonSize = Math.ceil(mr * 2.6);
    if (cachedMoonCanvas.width !== moonSize || cachedMoonCanvas.height !== moonSize) {
      cachedMoonCanvas.width = moonSize;
      cachedMoonCanvas.height = moonSize;
    }
    const mctx = cachedMoonCanvas.getContext('2d');
    if (mctx) {
      mctx.clearRect(0, 0, moonSize, moonSize);
      const c = moonSize / 2;
      const crescentGrad = mctx.createLinearGradient(c - mr, c - mr, c + mr, c + mr);
      crescentGrad.addColorStop(0, palette.accent);
      crescentGrad.addColorStop(0.55, palette.secondary);
      crescentGrad.addColorStop(1, palette.primary);
      mctx.fillStyle = crescentGrad;
      mctx.beginPath();
      mctx.arc(c, c, mr, 0, Math.PI * 2);
      mctx.fill();

      mctx.globalCompositeOperation = 'destination-out';
      mctx.beginPath();
      mctx.arc(c + mr * 0.34, c - mr * 0.22, mr * 0.84, 0, Math.PI * 2);
      mctx.fill();
      mctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(cachedMoonCanvas, mx - c, my - c);
    }
    ctx.restore();
  }

  // Hanging ornate lanterns
  nodes.forEach((node, i) => {
    const rev = easeOutCubic((sec - 0.65 - i * 0.22) / 1.1);
    if (rev <= 0) return;

    const swing = Math.sin(sec * 1.1 + i * 1.35) * (0.045 + (i % 2) * 0.02);
    const chainTopY = 0;
    const targetY = node.y;
    const lanternY = targetY - (1 - rev) * 160;

    ctx.save();
    ctx.translate(node.x, chainTopY);
    ctx.rotate(swing);
    ctx.translate(-node.x, -chainTopY);

    // Chain
    ctx.beginPath();
    ctx.moveTo(node.x, 0);
    ctx.lineTo(node.x, lanternY - 46 * node.size);
    ctx.strokeStyle = rgba(palette.secondary, 0.55);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const s = node.size;
    const lx = node.x;
    const ly = lanternY;
    const flicker = 0.82 + 0.18 * Math.sin(sec * 5.2 + i * 2.1);

    // Candle radial glow
    const lg = ctx.createRadialGradient(lx, ly, 4, lx, ly, 92 * s);
    lg.addColorStop(0, rgba(palette.accent, 0.42 * flicker));
    lg.addColorStop(0.45, rgba(palette.secondary, 0.16 * flicker));
    lg.addColorStop(1, rgba(palette.primary, 0));
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(lx, ly, 92 * s, 0, Math.PI * 2);
    ctx.fill();

    // Lantern dome top
    ctx.beginPath();
    ctx.moveTo(lx - 26 * s, ly - 26 * s);
    ctx.quadraticCurveTo(lx, ly - 58 * s, lx + 26 * s, ly - 26 * s);
    ctx.closePath();
    ctx.fillStyle = shadeColor(palette.primary, 0.72);
    ctx.fill();
    ctx.strokeStyle = palette.secondary;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Top ring
    ctx.beginPath();
    ctx.arc(lx, ly - 52 * s, 6 * s, 0, Math.PI * 2);
    ctx.strokeStyle = palette.secondary;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Lantern glass body
    drawPolygon(
      ctx,
      [
        [lx - 26 * s, ly - 26 * s],
        [lx + 26 * s, ly - 26 * s],
        [lx + 32 * s, ly + 10 * s],
        [lx + 20 * s, ly + 36 * s],
        [lx - 20 * s, ly + 36 * s],
        [lx - 32 * s, ly + 10 * s],
      ],
      rgba(palette.accent, 0.75 * flicker),
      shadeColor(palette.primary, 0.75),
      2.6
    );

    // Warm flame core
    const fg = ctx.createRadialGradient(lx, ly + 6 * s, 1, lx, ly + 6 * s, 22 * s);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.5, palette.secondary);
    fg.addColorStop(1, rgba(palette.primary, 0));
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(lx, ly + 6 * s, 22 * s, 0, Math.PI * 2);
    ctx.fill();

    // Lattice ribs
    ctx.strokeStyle = shadeColor(palette.primary, 0.55);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(lx - 10 * s, ly - 26 * s);
    ctx.lineTo(lx - 10 * s, ly + 36 * s);
    ctx.moveTo(lx + 10 * s, ly - 26 * s);
    ctx.lineTo(lx + 10 * s, ly + 36 * s);
    ctx.moveTo(lx - 30 * s, ly + 8 * s);
    ctx.lineTo(lx + 30 * s, ly + 8 * s);
    ctx.stroke();

    // Lantern base pedestal
    drawPolygon(
      ctx,
      [
        [lx - 22 * s, ly + 36 * s],
        [lx + 22 * s, ly + 36 * s],
        [lx + 14 * s, ly + 48 * s],
        [lx - 14 * s, ly + 48 * s],
      ],
      shadeColor(palette.primary, 0.65),
      palette.secondary,
      1.8
    );

    // Hanging finial tassel
    ctx.beginPath();
    ctx.moveTo(lx, ly + 48 * s);
    ctx.lineTo(lx, ly + 62 * s);
    ctx.strokeStyle = palette.secondary;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx, ly + 65 * s, 3.2 * s, 0, Math.PI * 2);
    ctx.fillStyle = palette.secondary;
    ctx.fill();

    ctx.restore();
  });
}

/* ───────────────────────── TEMPLATE 6: MOONLIGHT BUTTERFLIES ───────────────────────── */
function drawButterfly(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  flap: number,
  angle: number,
  palette: PaletteConfig
) {
  const wingScale = 0.28 + 0.72 * Math.abs(Math.cos(flap));
  const r = 42 * size;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Soft aura
  const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.45);
  aura.addColorStop(0, rgba(palette.accent, 0.22));
  aura.addColorStop(1, rgba(palette.primary, 0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir * wingScale, 1);

    // Upper wing
    const ug = ctx.createLinearGradient(0, -r * 0.6, r * 1.1, r * 0.1);
    ug.addColorStop(0, palette.accent);
    ug.addColorStop(0.5, palette.secondary);
    ug.addColorStop(1, palette.primary);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(r * 0.4, -r * 0.95, r * 1.28, -r * 0.75, r * 1.05, r * 0.05);
    ctx.bezierCurveTo(r * 0.75, r * 0.28, r * 0.3, r * 0.18, 0, 0);
    ctx.fillStyle = ug;
    ctx.fill();
    ctx.strokeStyle = rgba(palette.accent, 0.7);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Lower wing
    const lg = ctx.createLinearGradient(0, 0, r * 0.75, r * 0.85);
    lg.addColorStop(0, palette.secondary);
    lg.addColorStop(1, shadeColor(palette.primary, 0.75));
    ctx.beginPath();
    ctx.moveTo(0, r * 0.06);
    ctx.bezierCurveTo(r * 0.62, r * 0.08, r * 0.92, r * 0.56, r * 0.42, r * 0.86);
    ctx.bezierCurveTo(r * 0.12, r * 0.82, 0, r * 0.45, 0, r * 0.06);
    ctx.fillStyle = lg;
    ctx.fill();

    // Subtle luminous spots
    ctx.beginPath();
    ctx.arc(r * 0.68, -r * 0.26, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = rgba(palette.accent, 0.65);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.36, r * 0.48, r * 0.08, 0, Math.PI * 2);
    ctx.fillStyle = rgba(palette.accent, 0.55);
    ctx.fill();

    ctx.restore();
  }

  // Body
  ctx.beginPath();
  ctx.ellipse(0, r * 0.08, r * 0.075, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#18141f';
  ctx.fill();

  // Antennae
  ctx.strokeStyle = rgba(palette.accent, 0.8);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-2, -r * 0.2);
  ctx.quadraticCurveTo(-r * 0.2, -r * 0.55, -r * 0.28, -r * 0.6);
  ctx.moveTo(2, -r * 0.2);
  ctx.quadraticCurveTo(r * 0.2, -r * 0.55, r * 0.28, -r * 0.6);
  ctx.stroke();

  ctx.restore();
}

function renderButterflies(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  sec: number
) {
  const { palette, nodes } = config;
  const branchRev = ease(sec / 2.2);

  // Elegant silhouette branch framing lower edge
  if (branchRev > 0) {
    ctx.save();
    ctx.strokeStyle = shadeColor(palette.leaf, 0.85);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(60, 920);
    ctx.quadraticCurveTo(180, 760, 288 + (branchRev - 1) * 100, 680);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(516, 910);
    ctx.quadraticCurveTo(410, 790, 320, 710);
    ctx.stroke();

    // Small glowing botanical blossoms on branches
    const buds: Array<[number, number]> = [
      [155, 810],
      [215, 748],
      [270, 695],
      [365, 755],
      [430, 815],
    ];
    buds.forEach(([bx, by], i) => {
      const br = ease((sec - 0.8 - i * 0.2) / 0.6);
      if (br <= 0) return;
      drawLeaf(ctx, bx, by, bx - 22 * br, by - 26 * br, 9 * br, palette.leaf);
      ctx.beginPath();
      ctx.arc(bx, by, 7 * br, 0, Math.PI * 2);
      ctx.fillStyle = palette.accent;
      ctx.fill();
    });
    ctx.restore();
  }

  // Animated flying butterflies
  nodes.forEach((node, i) => {
    const rev = easeInOutSine((sec - 0.4 - i * 0.22) / 1.2);
    if (rev <= 0) return;
    const bx = node.x + Math.sin(sec * 0.9 + i * 1.4) * 20;
    const by = node.y + Math.cos(sec * 1.15 + i * 1.1) * 16 + (1 - rev) * 90;
    const flap = sec * (6.2 + (i % 3) * 1.1) + i * 1.8;
    const tilt = (node.rotation ?? 0) + Math.sin(sec * 0.8 + i) * 0.14;
    ctx.save();
    ctx.globalAlpha = rev;
    drawButterfly(ctx, bx, by, node.size * (0.7 + 0.3 * rev), flap, tilt, palette);
    ctx.restore();
  });
}

/* ───────────────────────── CUSTOM PYTHON PRIMITIVES FALLBACK ───────────────────────── */
function renderCustomPrimitives(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  sec: number
) {
  const prims = config.customPrimitives ?? [];
  const reveal = ease(sec / Math.min(3.5, Math.max(1.5, config.duration * 0.35)));
  const count = Math.ceil(prims.length * reveal);
  for (let i = 0; i < count; i++) {
    const p = prims[i];
    if (p.kind === 'ellipse' && p.coords.length >= 4) {
      drawEllipse(ctx, p.coords[0], p.coords[1], p.coords[2], p.coords[3], p.fill, p.outline, p.width ?? 1);
    } else if (p.kind === 'line' && p.coords.length >= 4) {
      ctx.beginPath();
      ctx.moveTo(p.coords[0], p.coords[1]);
      for (let j = 2; j + 1 < p.coords.length; j += 2) {
        ctx.lineTo(p.coords[j], p.coords[j + 1]);
      }
      ctx.strokeStyle = p.fill || p.outline || config.palette.accent;
      ctx.lineWidth = p.width ?? 2;
      ctx.lineCap = 'round';
      ctx.stroke();
    } else if (p.kind === 'polygon' && p.coords.length >= 6) {
      const pts: Array<[number, number]> = [];
      for (let j = 0; j + 1 < p.coords.length; j += 2) {
        pts.push([p.coords[j], p.coords[j + 1]]);
      }
      drawPolygon(ctx, pts, p.fill || config.palette.primary, p.outline, p.width ?? 1);
    } else if (p.kind === 'text' && p.coords.length >= 2 && p.text) {
      ctx.fillStyle = p.fill || config.palette.accent;
      ctx.font = '600 22px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.coords[0], p.coords[1]);
    }
  }
}

/* ───────────────────────── MAIN FRAME ENTRY ───────────────────────── */
export function renderAnimationFrame(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW = config.width,
  targetH = config.height,
  sourceCodeForScroll = ''
) {
  if (canRenderWithDiamondEngine(config, sourceCodeForScroll) && (!config.customMode || sourceCodeForScroll.includes('EDGE_CHARS') || sourceCodeForScroll.includes('diamondart'))) {
    const ok = renderDiamondFrame(ctx, config, seconds, targetW, targetH, sourceCodeForScroll);
    if (ok) return;
  }

  if (!config.customMode) {
    if (config.template === 'particle-butterfly') {
      const ok = renderWebGLButterflyFrame(
        ctx,
        config,
        seconds,
        targetW,
        targetH,
        sourceCodeForScroll
      );
      if (!ok) {
        renderParticleButterflyFrame(
          ctx,
          config,
          seconds,
          targetW,
          targetH,
          sourceCodeForScroll
        );
      }
      return;
    }
    const glOk = renderWebGLSceneFrame(
      ctx,
      config,
      seconds,
      targetW,
      targetH,
      sourceCodeForScroll,
      buildWebGLTemplateScene
    );
    if (!glOk) {
      renderDotMatrixArtFrame(
        ctx,
        config,
        seconds,
        targetW,
        targetH,
        sourceCodeForScroll
      );
    }
    return;
  }

  const sec = Math.max(0, seconds) * config.speed;
  const { palette, template } = config;

  ctx.save();
  ctx.clearRect(0, 0, targetW, targetH);

  // 1. Full-bleed background with subtle warm spotlight
  drawBackground(ctx, targetW, targetH, palette);

  // 2. Subtle atmospheric diagonal light rays
  if (config.showRays) {
    drawLightRays(ctx, targetW, targetH, sec, palette);
  }

  // 3. Rear drifting particles
  drawParticles(ctx, targetW, targetH, sec, config, 0.58);

  // 4. Centered aspect-preserving art stage (matches 576×1024 reference coords)
  const fitScale = Math.min(targetW / REF_W, targetH / REF_H) * (targetW > targetH ? 0.96 : 1);
  const offsetX = (targetW - REF_W * fitScale) / 2;
  const offsetY = (targetH - REF_H * fitScale) / 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(fitScale, fitScale);

  if (config.customMode && config.customPrimitives && config.customPrimitives.length > 0) {
    renderCustomPrimitives(ctx, config, sec);
  } else if (template === 'tulip' || template === 'rose' || template === 'sunflower') {
    const stemReveal = ease(sec / 3.0);
    // Stems & leaves fanning out from gathered base
    for (const node of config.nodes) {
      const spreadX = node.x + (node.x - 288) * 0.08;
      drawStemAndLeaves(ctx, spreadX, node.y, node.size, stemReveal, palette.leaf);
    }

    // Sequential flower bloom heads
    config.nodes.forEach((node, i) => {
      const start = 1.0 + i * (template === 'sunflower' ? 0.16 : 0.105);
      const rev = ease((sec - start) / 0.65);
      if (rev > 0) {
        if (template === 'tulip') {
          drawTulipHead(ctx, node.x, node.y, node.size, rev, palette);
        } else if (template === 'rose') {
          drawRoseHead(ctx, node.x, node.y, node.size, rev, palette, i, sec);
        } else {
          drawSunflowerHead(ctx, node.x, node.y, node.size, rev, palette, i, sec);
        }
      }
    });

    // Kraft wrapping unfolds after flowers gather
    const paperRev = ease((sec - 2.1) / 1.35);
    drawWrapping(ctx, paperRev, palette);

    // Satin bow settles on top
    const bowRev = ease((sec - 3.0) / 1.0);
    drawBow(ctx, bowRev, palette);

    // Gentle final shimmer halo
    if (config.showGlow && sec > 4) {
      const pulse = (Math.sin(sec * 1.2) + 1) / 2;
      ctx.save();
      ctx.filter = 'blur(20px)';
      ctx.beginPath();
      ctx.ellipse(287.5, 562.5, 172.5, 337.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(palette.accent, 0.04 + 0.045 * pulse);
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.restore();
    }
  } else if (template === 'heart') {
    renderFloralHeart(ctx, config, sec);
  } else if (template === 'lantern') {
    renderCrescentLanterns(ctx, config, sec);
  } else if (template === 'butterfly') {
    renderButterflies(ctx, config, sec);
  }

  ctx.restore();

  // 5. Foreground drifting particles
  drawParticles(ctx, targetW, targetH, sec + 1.7, config, 0.92);

  // 6. Optional title greeting overlay
  const trimmedTitle = config.titleText.trim();
  if (trimmedTitle) {
    const titleRev = ease((sec - 2.4) / 1.2);
    if (titleRev > 0) {
      ctx.save();
      ctx.globalAlpha = titleRev;
      const fontSize = Math.round(clamp(Math.min(targetW, targetH) * 0.052, 20, 42));
      ctx.font = `600 ${fontSize}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = rgba(palette.bgBase, 0.85);
      ctx.shadowBlur = 12;
      ctx.fillStyle = rgba(palette.accent, 0.96);
      const titleY = targetH * (targetH > targetW ? 0.13 : 0.11);
      ctx.fillText(trimmedTitle, targetW / 2, titleY);
      ctx.restore();
    }
  }

  // 7. Signature watermark at bottom center (matching bouquet_animation.py)
  const sig = config.signature.trim();
  if (sig) {
    ctx.save();
    const sigSize = Math.max(13, Math.round(Math.min(targetW, targetH) * 0.034));
    ctx.font = `500 ${sigSize}px "IBM Plex Sans Arabic", "JetBrains Mono", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sigY = targetH - Math.max(26, Math.round(targetH * 0.044));
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(20, 10, 10, 0.65)';
    ctx.strokeText(sig, targetW / 2, sigY);
    ctx.fillStyle = 'rgba(245, 220, 210, 0.78)';
    ctx.fillText(sig, targetW / 2, sigY);
    ctx.restore();
  }

  ctx.restore();
}
