import type { AnimationConfig } from '../types/studio';
import { hexToRgb, mixColor } from './math';
import { ASCII_COMPOSITE_FRAG, createAsciiAtlasTexture } from './asciiAtlas';
import { drawCodeTerminal } from './diamondScenes';

/**
 * Universal WebGL Custom-Shader 3D Particle Engine (shared by all 14 templates
 * alongside the dedicated morpho butterfly engine in `webglButterfly.ts`).
 *
 * Features:
 * - 120,000–190,000 tiny 1–2px WebGL point sprites on real 3D parametric surfaces
 * - Per-vertex analytical 3D normals (aNormal) + per-vertex material RGB (aColor)
 * - Hardware DEPTH_TEST occlusion so near petals/leaves/stems hide far parts
 * - Lighting: dark base AO -> saturated mid -> crisp Fresnel thin rim -> Blinn-Phong specular
 * - Material modes: solid botanical, luminous silk/glow, translucent glass/organza,
 *   metallic brass, emissive flame/core, and 3D tumbling falling petals
 * - 0–7s smoothstep spiral vortex assembly, staggered part-by-part
 * - 7–15s gentle 3D sway/rotation/pendulum/ripple/wing-flap + diagonal light sweep
 * - Multi-pass thresholded two-size FBO Bloom (tight half-res + wide quarter-res)
 * - 720×1280 layout: WebGL art top (720×820) + developer name & live typing code below
 *   + continuous full-frame falling golden dust spanning y = 0..1280.
 */

const REF_W = 720;
const REF_ART = 820;
const REF_H = 1280;

export const FLOATS_PER_VERT = 18;

export interface RgbF {
  r: number;
  g: number;
  b: number;
}

export function hexToRgbF(hex: string): RgbF {
  const c = hexToRgb(hex);
  return { r: c.r / 255, g: c.g / 255, b: c.b / 255 };
}

export function mixRgbF(a: RgbF, b: RgbF, t: number): RgbF {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
}

export function mulRgbF(a: RgbF, m: number): RgbF {
  return { r: a.r * m, g: a.g * m, b: a.b * m };
}

export function makeRng(seed: number) {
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

export interface MeshVertex {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  r: number;
  g: number;
  b: number;
  uShade: number;
  matKind: number;
  group: number;
  delay: number;
  seed: number;
  sr: number;
  sa: number;
  sy: number;
}

/**
 * Packed typed-array builder for watertight 3D triangle meshes + crisp point details.
 * Stride = 18 floats:
 *  0..2  aPos    (x, y, z)
 *  3..5  aNormal (nx, ny, nz)
 *  6..8  aColor  (r, g, b)
 *  9..11 aMeta   (uShade, matKind, motionGroup)
 *        matKind:     0=botanical/solid, 1=luminous/rim/filament, 2=glass/organza, 3=metal/satin, 4=emissive/core, 5=rim edge
 *        motionGroup: 0=hero sway, 1..7=pendulum/flap/butterfly sub-group (6=static/moon when mode!=swarm),
 *                     8=pond ripple, 9=floating inner, 10=waving silk threads, 11=pollen swarm, 12=falling petal
 * 12..14 aStyle  (delay, seed, size)
 * 15..17 aSwirl  (startR, startAngle, startY)
 */
export class SceneCloudBuilder {
  private buf: number[] = [];
  private meshOpaque: number[] = [];
  private meshGlass: number[] = [];
  rng: ReturnType<typeof makeRng>;

  constructor(seed: number) {
    this.rng = makeRng(seed);
  }

  get count(): number {
    return this.buf.length / FLOATS_PER_VERT;
  }

  get opaqueCount(): number {
    return this.meshOpaque.length / FLOATS_PER_VERT;
  }

  get glassCount(): number {
    return this.meshGlass.length / FLOATS_PER_VERT;
  }

  /** Generate coherent part-level swirl parameters so triangle meshes unfold without tearing */
  makePartSwirl(minR = 1.1, maxR = 2.8): [number, number, number] {
    const r = minR + this.rng.rand() * (maxR - minR);
    const a = this.rng.rand() * Math.PI * 2;
    const y = (this.rng.rand() - 0.5) * 2.2;
    return [r, a, y];
  }

  /** Push a point sprite vertex (silk threads, pollen swarm, baby's breath, sparkles, stamens) */
  push(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    uShade: number,
    matKind: number,
    motionGroup: number,
    delay: number,
    size = 1.45,
    swirlMin = 1.5,
    swirlMax = 4.2
  ) {
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const rng = this.rng;
    const sr = swirlMin + rng.rand() * (swirlMax - swirlMin);
    const sa = rng.rand() * Math.PI * 2;
    const sy = (rng.rand() - 0.5) * 3.8;
    this.buf.push(
      x, y, z,
      nx / nLen, ny / nLen, nz / nLen,
      r, g, b,
      uShade, matKind, motionGroup,
      delay, rng.rand(), size,
      sr, sa, sy
    );
  }

  /** Push a single triangle vertex into either the opaque or translucent glass mesh buffer */
  private pushMeshVert(target: number[], v: MeshVertex) {
    const nLen = Math.hypot(v.nx, v.ny, v.nz) || 1;
    target.push(
      v.x, v.y, v.z,
      v.nx / nLen, v.ny / nLen, v.nz / nLen,
      v.r, v.g, v.b,
      v.uShade, v.matKind, v.group,
      v.delay, v.seed, 1.0,
      v.sr, v.sa, v.sy
    );
  }

  /** Push a watertight 3D triangle */
  addTri(a: MeshVertex, b: MeshVertex, c: MeshVertex, glass = false) {
    const target = glass ? this.meshGlass : this.meshOpaque;
    this.pushMeshVert(target, a);
    this.pushMeshVert(target, b);
    this.pushMeshVert(target, c);
  }

  /**
   * Emit a 100% watertight solid 3D triangle grid (rows × cols vertices => 2*(rows-1)*(cols-1) tris).
   * Zero pinholes at any angle, zoom, or aspect ratio!
   */
  addQuadGrid(
    rows: number,
    cols: number,
    glass: boolean,
    evalVertex: (u: number, v: number, ri: number, ci: number) => MeshVertex
  ) {
    const rN = Math.max(2, rows);
    const cN = Math.max(2, cols);
    const grid: MeshVertex[] = new Array(rN * cN);
    for (let ri = 0; ri < rN; ri++) {
      const u = ri / (rN - 1);
      for (let ci = 0; ci < cN; ci++) {
        const v = ci / (cN - 1);
        grid[ri * cN + ci] = evalVertex(u, v, ri, ci);
      }
    }
    // Derive exact finite-difference surface normals from the evaluated 3D ruffled positions
    // so petals, leaves, paper pleats, and bow ribbons catch crisp velvet lighting instead of smooth balloon shading.
    const smoothNx = new Float32Array(rN * cN);
    const smoothNy = new Float32Array(rN * cN);
    const smoothNz = new Float32Array(rN * cN);
    for (let ri = 0; ri < rN; ri++) {
      const r0 = Math.max(0, ri - 1);
      const r1 = Math.min(rN - 1, ri + 1);
      for (let ci = 0; ci < cN; ci++) {
        const c0 = Math.max(0, ci - 1);
        const c1 = Math.min(cN - 1, ci + 1);
        const idx = ri * cN + ci;
        const orig = grid[idx];
        const pu0 = grid[r0 * cN + ci];
        const pu1 = grid[r1 * cN + ci];
        const pv0 = grid[ri * cN + c0];
        const pv1 = grid[ri * cN + c1];
        const dux = pu1.x - pu0.x;
        const duy = pu1.y - pu0.y;
        const duz = pu1.z - pu0.z;
        const dvx = pv1.x - pv0.x;
        const dvy = pv1.y - pv0.y;
        const dvz = pv1.z - pv0.z;
        let nx = duy * dvz - duz * dvy;
        let ny = duz * dvx - dux * dvz;
        let nz = dux * dvy - duy * dvx;
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-6) {
          nx /= len;
          ny /= len;
          nz /= len;
          if (nx * orig.nx + ny * orig.ny + nz * orig.nz < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          // Blend 85% true ruffled normal + 15% analytical normal to avoid pole noise
          smoothNx[idx] = nx * 0.85 + orig.nx * 0.15;
          smoothNy[idx] = ny * 0.85 + orig.ny * 0.15;
          smoothNz[idx] = nz * 0.85 + orig.nz * 0.15;
        } else {
          smoothNx[idx] = orig.nx;
          smoothNy[idx] = orig.ny;
          smoothNz[idx] = orig.nz;
        }
      }
    }
    for (let i = 0; i < rN * cN; i++) {
      grid[i].nx = smoothNx[i];
      grid[i].ny = smoothNy[i];
      grid[i].nz = smoothNz[i];
    }
    const target = glass ? this.meshGlass : this.meshOpaque;
    for (let ri = 0; ri < rN - 1; ri++) {
      for (let ci = 0; ci < cN - 1; ci++) {
        const p00 = grid[ri * cN + ci];
        const p10 = grid[(ri + 1) * cN + ci];
        const p01 = grid[ri * cN + (ci + 1)];
        const p11 = grid[(ri + 1) * cN + (ci + 1)];
        this.pushMeshVert(target, p00);
        this.pushMeshVert(target, p10);
        this.pushMeshVert(target, p11);
        this.pushMeshVert(target, p00);
        this.pushMeshVert(target, p11);
        this.pushMeshVert(target, p01);
      }
    }
  }

  build(): Float32Array {
    return new Float32Array(this.buf);
  }

  buildMeshOpaque(): Float32Array {
    return new Float32Array(this.meshOpaque);
  }

  buildMeshGlass(): Float32Array {
    return new Float32Array(this.meshGlass);
  }
}

export interface SceneBuildSpec {
  verts: Float32Array;
  vertCount: number;
  meshOpaqueVerts: Float32Array;
  meshOpaqueCount: number;
  meshGlassVerts: Float32Array;
  meshGlassCount: number;
  haloColor: RgbF;
  haloIntensity: number;
  dustColor: RgbF;
  starCount: number;
  /** Subtle extra camera/scene motion tuning */
  swayAmp: number;
  yawAmp: number;
  /** Optional custom pendulum anchor Y (for lanterns), flap flags, or living particle modes */
  motionMode: 'standard' | 'lantern' | 'pond' | 'butterflySwarm' | 'dome' | 'peonyButterflies' | 'daisyLight';
  /** Atmospheric backdrop style: 0=pure black, 1=sunbeams, 2=amberSmoke, 3=roseAura, 4=lilySmoke, 5=moonMist, 6=cosmos */
  bgMode?: number;
  /** Typographic ASCII glyph bank: 0=sakura, 1=peony, 2=rose, 3=blossom/organza, 4=butterfly */
  styleHint?: number;
  /** Bouquet ribbon knot UV (0..1, bottom-up WebGL coords) for directional wrap strokes */
  knotUv?: [number, number];
  /** Exact Python reference BLOOM_TINT RGB multiplier (0..1) */
  bloomTint?: [number, number, number];
  /** Per-template vertex reveal mode (0..9): each template unfolds with its own choreography */
  revealMode?: number;
  /** Per-template living Canvas 2D overlay mode (0..9) */
  effectMode?: number;
  /** Per-template 4-point cross sparkle RGB tint (0..1) */
  sparkleTint?: [number, number, number];
  /** Per-template sparkle intensity/density multiplier */
  sparkleGain?: number;
  /** Per-template bloom intensity multiplier */
  glowGain?: number;
  /** Per-template ASCII micro-shimmer mode (0=classic, 1=crystal, 2=candle, 3=water, 4=iridescent) */
  scanMode?: number;
  /** Optional accent colors for Canvas 2D living overlays */
  overlayAccent?: string;
  overlaySecondary?: string;
  anchors?: Float32Array; // Up to 7 vec3 anchors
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

const BG_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform vec3 uBgBase;
uniform vec3 uBgGlow;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uTime;
uniform float uBgMode;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vUv - vec2(0.5, 0.52);
  p.x *= 0.878; // 720 / 820 aspect
  float d = length(p);
  float pulse = 0.90 + 0.10 * sin(uTime * 0.85);

  // Pure pitch black #000000 background matching all 4 reference Python scripts
  vec3 col = vec3(0.0);

  if (uBgMode > 5.5) {
    // Butterfly swarm & lanterns: pure black with subtle midnight aura behind hero
    col += mix(uBgGlow, vec3(0.05, 0.08, 0.18), 0.45) * exp(-d * d * 2.5) * 0.52;
    col += mix(uPrimary, uSecondary, 0.42) * exp(-d * d * 5.6) * pulse * 0.16;
  } else if (uBgMode > 4.5) {
    // Sakura moonlit night: pitch black + wispy horizontal clouds drifting past upper-left moon
    vec2 cp = vec2(vUv.x * 2.8 - uTime * 0.035, vUv.y * 5.2);
    float c1 = fbm(cp + vec2(0.0, 1.2));
    float cMask = smoothstep(0.45, 0.82, c1) * exp(-pow((vUv.y - 0.72) * 3.4, 2.0)) * exp(-pow((vUv.x - 0.26) * 2.5, 2.0));
    col += vec3(0.14, 0.10, 0.12) * cMask * 0.75;
    // Soft moonlit rose-taupe halo matching MOON_HALO = 0.15
    vec2 mDv = vUv - vec2(0.32, 0.73);
    mDv.x *= 0.878;
    float mD = length(mDv);
    col += vec3(0.88, 0.58, 0.62) * exp(-max(mD - 0.16, 0.0) / 0.10) * 0.16 * pulse;
  } else if (uBgMode > 3.5) {
    // Stargazer Lily: pure black + curling translucent crimson-pink silk-smoke ribbons framing edges
    vec2 sp = vUv * vec2(3.0, 2.4);
    float w = fbm(sp + vec2(uTime * 0.06, -uTime * 0.04));
    float rib = abs(sin((vUv.x * 4.5 + w * 2.4 + uTime * 0.08) * 3.14159));
    float edgeMask = smoothstep(0.16, 0.58, length((vUv - vec2(0.5, 0.5)) * vec2(1.05, 0.92)));
    float smoke = pow(1.0 - rib, 4.5) * edgeMask;
    col += mix(uPrimary, uSecondary, 0.48) * smoke * 0.32;
    col += vec3(0.16, 0.04, 0.08) * exp(-d * d * 3.6) * 0.36 * pulse;
  } else if (uBgMode > 2.5) {
    // Luminous Roses: pure black + subtle deep velvet crimson aura behind blooms (Video 2)
    float mist = fbm(vUv * 3.0 + vec2(uTime * 0.025, -uTime * 0.018));
    float halo = exp(-d * d * 4.2) * (0.48 + 0.36 * mist) * pulse;
    col += mix(uPrimary * 0.24, vec3(0.14, 0.03, 0.05), 0.55) * halo * 0.36;
  } else if (uBgMode > 1.5) {
    // Sunflower bouquet: pure black + soft warm golden-amber smoke haze behind blooms (Video 4)
    vec2 sp = vUv * vec2(2.6, 2.2) + vec2(-uTime * 0.032, -uTime * 0.04);
    float s1 = fbm(sp);
    float s2 = fbm(sp * 1.9 + vec2(s1 * 1.5, -s1 * 1.0));
    float smokeMask = smoothstep(0.28, 0.80, s2) * exp(-length((vUv - vec2(0.50, 0.56)) * vec2(1.55, 1.3)) * 1.75);
    vec3 amber = mix(vec3(0.46, 0.26, 0.05), vec3(0.76, 0.50, 0.16), s1);
    col += amber * smokeMask * 0.36 * pulse;
  } else if (uBgMode > 0.5) {
    // Tulip bouquet: pure black + diagonal golden sunbeam god-rays from top-left
    vec2 origin = vec2(-0.08, 1.08);
    vec2 dv = vUv - origin;
    float ang = atan(dv.y, dv.x);
    float distR = length(dv);
    float ray1 = pow(max(0.0, sin(ang * 11.0 + 0.4)), 6.0);
    float ray2 = pow(max(0.0, sin(ang * 19.0 - 1.2)), 8.0);
    float rays = (ray1 * 0.72 + ray2 * 0.48) * exp(-distR * 1.35) * smoothstep(0.05, 0.45, distR);
    col += vec3(0.46, 0.30, 0.16) * rays * 0.38 * pulse;
  } else {
    // Pure pitch black backdrop matching peony & daisy reference videos
    col += mix(uBgGlow, uPrimary * 0.10, 0.4) * exp(-d * d * 4.2) * 0.14 * pulse;
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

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

const SCENE_VERT = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute vec3 aMeta;   // uShade, matKind, motionGroup
attribute vec3 aStyle;  // delay, seed, size
attribute vec3 aSwirl;  // startR, startAng, startY

uniform float uTime;
uniform vec2 uAspect;
uniform vec2 uMotionAmp; // (swayAmp, yawAmp)
uniform float uMotionMode; // 0=standard, 1=lantern, 2=pond, 3=butterflySwarm, 4=dome
uniform float uRevealMode; // 0=stemUp, 1=spiral, 2=crystalRise, 3=starburst, 4=fanWave, 5=centerRipple, 6=pondRise, 7=domeCurtain, 8=heartTrace, 9=lanternDrop
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform vec3 uAnchor0;
uniform vec3 uAnchor1;
uniform vec3 uAnchor2;
uniform vec3 uAnchor3;
uniform vec3 uAnchor4;
uniform vec3 uAnchor5;
uniform vec3 uAnchor6;

varying vec3 vColor;
varying float vAlpha;
varying float vMatKind;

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

vec3 getAnchor(float g) {
  if (g < 1.5) return uAnchor0;
  if (g < 2.5) return uAnchor1;
  if (g < 3.5) return uAnchor2;
  if (g < 4.5) return uAnchor3;
  if (g < 5.5) return uAnchor4;
  if (g < 6.5) return uAnchor5;
  return uAnchor6;
}

void main() {
  float uShade = aMeta.x;
  float matKind = aMeta.y;
  float grp = aMeta.z;
  float delay = aStyle.x;
  float ptSeed = aStyle.y;

  // ── 1) Per-template organic reveal timing & choreography (0–5.6s) ──
  float dur = 1.28;
  float modDelay = delay;
  if (uRevealMode > 0.5 && uRevealMode < 1.5) {
    // Sunflower: clockwise golden-angle spiral bloom from seed disk outward
    float rad = length(aPos.xy);
    float ang = atan(aPos.y, aPos.x + 0.0001);
    modDelay = clamp(rad * 2.25 + fract((ang + 3.14159) / 6.28318) * 0.65, 0.0, 3.8);
    dur = 1.15;
  } else if (uRevealMode > 1.5 && uRevealMode < 2.5) {
    // Orchid Vase: vertical crystal rise from bottom base upward through stems to blooms
    modDelay = clamp((aPos.y + 0.90) * 1.95 + abs(aPos.x) * 0.35, 0.0, 4.0);
    dur = 1.18;
  } else if (uRevealMode > 2.5 && uRevealMode < 3.5) {
    // Stargazer Lily: dramatic starburst pop radiating from center throats outward
    float rad = length(aPos.xy - vec2(-0.08, 0.12));
    modDelay = clamp(delay * 0.52 + rad * 1.85, 0.0, 3.8);
    dur = 1.05;
  } else if (uRevealMode > 3.5 && uRevealMode < 4.5) {
    // Lavender Bouquet: sweeping left-to-right fan wave across stems
    modDelay = clamp((aPos.x + 0.78) * 2.05 + (aPos.y + 0.8) * 0.32, 0.0, 3.9);
    dur = 1.16;
  } else if (uRevealMode > 4.5 && uRevealMode < 5.5) {
    // Daisy Bouquet: crisp concentric ripple radiating outward from center hero daisy
    float rad = length(aPos.xy - vec2(0.02, 0.12));
    modDelay = clamp(rad * 2.55 + delay * 0.25, 0.0, 3.6);
    dur = 0.98;
  } else if (uRevealMode > 5.5 && uRevealMode < 6.5) {
    // Lotus Pond: expanding concentric ripple rising out of water plane
    float rad = length(aPos.xz);
    modDelay = clamp(rad * 1.95 + max(0.0, aPos.y + 0.28) * 2.1, 0.0, 3.9);
    dur = 1.24;
  } else if (uRevealMode > 6.5 && uRevealMode < 7.5) {
    // Glass Dome Rose: inner rose spirals up while outer glass dome descends as a curtain
    if (matKind > 1.5 && matKind < 2.5) {
      modDelay = clamp((0.72 - aPos.y) * 1.65 + 1.55, 1.4, 4.1);
      dur = 1.15;
    } else {
      modDelay = clamp(delay * 0.62 + (aPos.y + 0.8) * 0.65, 0.0, 3.1);
      dur = 1.12;
    }
  } else if (uRevealMode > 7.5 && uRevealMode < 8.5) {
    // Floral Heart: symmetric perimeter trace rising from bottom tip around both lobes
    float heartT = (aPos.y + 0.56) * 1.85 + abs(aPos.x) * 1.25;
    modDelay = clamp(heartT * 1.05 + delay * 0.22, 0.0, 3.8);
    dur = 1.12;
  } else if (uRevealMode > 8.5) {
    // Crescent & Lanterns: top-down hanging drop & settle from ceiling chains
    modDelay = clamp((0.98 - aPos.y) * 1.75 + abs(aPos.x) * 0.45, 0.0, 3.8);
    dur = 1.20;
  } else {
    // Tulip Bouquet (mode 0): bottom-up stem growth & petal unfurl from knot
    modDelay = clamp((aPos.y + 0.85) * 2.05 + delay * 0.28, 0.0, 3.9);
    dur = 1.22;
  }
  float e = smoothstep(0.0, 1.0, (uTime - modDelay) / dur);
  float lifeFade = smoothstep(4.6, 6.8, uTime);

  vec3 pos = aPos;
  vec3 norm = normalize(aNormal);

  // ── 2) Template-specific 3D living motion ──
  if (grp > 10.5 && grp < 11.5) {
    // Video 4: Sunflower golden pollen/firefly swarm arcing into flower centers
    float spCycle = mod(ptSeed * 5.7 + uTime * (0.20 + 0.12 * fract(ptSeed * 13.7)), 1.0);
    float climb = smoothstep(0.0, 1.0, spCycle);
    float inv = 1.0 - climb;
    float ang = aSwirl.y + spCycle * 4.2 + uTime * 0.5;
    float arcR = (0.35 + 0.65 * fract(ptSeed * 7.3)) * inv * 0.92;
    pos += vec3(cos(ang) * arcR, inv * 0.55 + sin(spCycle * 6.283) * 0.08, sin(ang) * arcR * 0.45);
    pos.y += sin(uTime * 3.0 + ptSeed * 18.0) * 0.025;
  } else if (grp > 9.5 && grp < 10.5) {
    // Video 2: Delicate waving calligraphic silk threads breathing around starlit roses
    float sway = sin(uTime * 1.15 + ptSeed * 12.0 + pos.y * 4.5) * 0.028 * lifeFade;
    float sway2 = cos(uTime * 0.92 + ptSeed * 9.0 + pos.x * 4.2) * 0.022 * lifeFade;
    pos.x += sway;
    pos.y += sway2 * 0.85;
    pos.z += sin(uTime * 1.4 + ptSeed * 7.0) * 0.018 * lifeFade;
  } else if (grp > 11.5 && grp < 12.5) {
    // Tumbling 3D falling petals drifting down smoothly (own group 12, zero overlap with butterflies!)
    float fallSpd = 0.13 + ptSeed * 0.13;
    float cycle = mod(ptSeed * 7.3 + (uTime - 1.6) * fallSpd, 1.0);
    pos.y = 1.25 - cycle * 2.5;
    pos.x += sin(uTime * (0.85 + ptSeed * 0.75) + ptSeed * 6.283) * 0.22;
    pos.z += cos(uTime * (0.65 + ptSeed * 0.45) + ptSeed * 5.0) * 0.16;
    mat3 mPet = rotY(uTime * 1.1 + ptSeed * 9.0) * rotX(uTime * 0.8 + ptSeed * 6.0);
    norm = normalize(mPet * norm);
  } else if (uMotionMode > 0.5 && uMotionMode < 1.5 && grp >= 1.0 && grp <= 3.5) {
    // Lanterns: graceful pendulum swing from top suspension anchor
    vec3 anc = getAnchor(grp);
    float ang = sin((uTime - 5.5) * (0.95 + grp * 0.18) + grp * 1.4) * 0.065 * lifeFade;
    pos -= anc;
    mat3 mSw = rotZ(ang) * rotY(sin(uTime * 0.4 + grp) * 0.08 * lifeFade);
    pos = mSw * pos;
    pos += anc;
    norm = normalize(mSw * norm);
  } else if (uMotionMode > 1.5 && uMotionMode < 2.5 && grp > 7.5 && grp < 8.5) {
    // Lotus pond expanding water ripples
    float wave = 1.0 + 0.04 * sin(uTime * 1.8 - length(pos.xz) * 5.5) * lifeFade;
    pos.x *= wave;
    pos.z *= wave;
    pos.y += 0.014 * sin(uTime * 2.1 - length(pos.xz) * 6.0) * lifeFade;
  } else if ((uMotionMode > 2.5 && uMotionMode < 3.5 || uMotionMode > 4.5 && uMotionMode < 5.5) && grp >= 1.0 && grp <= 7.5) {
    // Butterfly swarm (all 7 butterflies!) & Peony tiny fluttering butterflies: independent 3D flapping around each anchor!
    vec3 anc = getAnchor(grp);
    float ph = (uTime - 1.5) * (3.6 + mod(grp, 3.0) * 0.7) + grp * 1.9;
    float side = pos.x >= anc.x ? 1.0 : -1.0;
    float beat = sin(ph) + 0.22 * sin(2.0 * ph - 0.6);
    float flap = (0.62 * beat + 0.10) * side * smoothstep(0.8, 2.4, uTime);
    pos -= anc;
    mat3 mFlap = rotY(flap);
    pos = mFlap * pos;
    pos.y += sin(uTime * 1.55 + grp) * 0.048 * lifeFade;
    pos.x += cos(uTime * 0.92 + grp * 1.3) * 0.036 * lifeFade;
    pos += anc;
    norm = normalize(mFlap * norm);
  } else if (uMotionMode > 3.5 && uMotionMode < 4.5 && grp > 8.5 && grp < 9.5) {
    // Enchanted rose floating gently inside glass dome
    pos.y += sin((uTime - 5.5) * 1.3) * 0.045 * lifeFade;
    mat3 mFloat = rotY(sin((uTime - 5.5) * 0.5) * 0.22 * lifeFade);
    norm = normalize(mFloat * norm);
  }

  // Global gentle 3D hovering orientation & breathing sway
  float isStatic = (grp > 5.5 && grp < 6.5 && uMotionMode < 2.5) ? 1.0 : 0.0;
  float globalMul = 1.0 - isStatic;
  float introYaw = -0.06 + 0.05 * smoothstep(0.0, 5.5, uTime);
  float introPitch = 0.08 - 0.04 * smoothstep(0.0, 5.5, uTime);
  float liveYaw = uMotionAmp.y * 0.78 * sin((uTime - 5.5) * 0.58) * lifeFade * globalMul;
  float livePitch = 0.06 * sin((uTime - 5.5) * 0.44 + 1.0) * lifeFade * globalMul;
  float liveRoll = uMotionAmp.x * 0.72 * sin((uTime - 5.5) * 0.72) * lifeFade * globalMul;

  mat3 mGlobal = rotZ(liveRoll) * rotY(introYaw * globalMul + liveYaw) * rotX(introPitch * globalMul + livePitch);
  vec3 worldPos = mGlobal * (pos * 1.04);
  vec3 worldNorm = normalize(mGlobal * norm);

  worldPos.y += (0.02 + uMotionAmp.x * 1.15 * sin((uTime - 5.5) * 1.25) * lifeFade) * globalMul;
  worldPos.x += 0.02 * sin((uTime - 5.5) * 0.62) * lifeFade * globalMul;

  // ── 3) Distinct per-template unfolding displacement curve during reveal ──
  if (e < 0.9999 && (grp < 9.5 || grp > 10.5)) {
    float invE = 1.0 - e;
    float spin = aSwirl.y + uTime * (0.95 - 0.45 * e);
    vec3 drift = vec3(0.0);
    float sc = 1.0;

    if (uRevealMode > 0.5 && uRevealMode < 1.5) {
      // Sunflower: spiral swirl outward like golden seeds spinning open
      float r = invE * (0.34 + 0.16 * ptSeed);
      float a = atan(worldPos.y, worldPos.x + 0.0001) + invE * 2.35;
      float len = length(worldPos.xy);
      drift = vec3(cos(a) * len - worldPos.x, sin(a) * len - worldPos.y, -0.22 * invE) * 0.45 + vec3(cos(spin) * r * 0.4, sin(spin) * r * 0.4, 0.0);
      sc = 0.55 + 0.45 * e;
    } else if (uRevealMode > 1.5 && uRevealMode < 2.5) {
      // Orchid Vase: vertical glass crystallization glide upward
      drift = vec3(sin(spin) * 0.06 * invE, -0.34 * invE, -0.14 * invE);
      sc = 0.86 + 0.14 * e;
    } else if (uRevealMode > 2.5 && uRevealMode < 3.5) {
      // Stargazer Lily: starburst spring overshoot pop from center
      float spring = 1.0 + sin(e * 3.14159) * 0.12 * invE;
      drift = normalize(worldPos + vec3(0.0, 0.0, 0.001)) * (-0.36 * invE);
      sc = (0.48 + 0.52 * e) * spring;
    } else if (uRevealMode > 3.5 && uRevealMode < 4.5) {
      // Lavender Bouquet: sweeping breezy wave settling from the left
      drift = vec3(-0.36 * invE, -0.14 * invE + sin(spin) * 0.08 * invE, -0.10 * invE);
      sc = 0.82 + 0.18 * e;
    } else if (uRevealMode > 4.5 && uRevealMode < 5.5) {
      // Daisy Bouquet: cheerful crisp elastic pop from center
      float pop = 1.0 + sin(e * 3.14159) * 0.10 * invE;
      drift = vec3(0.0, -0.10 * invE, -0.18 * invE);
      sc = (0.58 + 0.42 * e) * pop;
    } else if (uRevealMode > 5.5 && uRevealMode < 6.5) {
      // Lotus Pond: buoyant rise emerging smoothly through ripples
      drift = vec3(cos(spin) * 0.08 * invE, -0.38 * invE, -0.12 * invE);
      sc = 0.78 + 0.22 * e;
    } else if (uRevealMode > 6.5 && uRevealMode < 7.5) {
      // Glass Dome Rose: glass dome drops from above; inner rose spirals up
      if (matKind > 1.5 && matKind < 2.5) {
        drift = vec3(0.0, 0.52 * invE, 0.0);
        sc = 0.94 + 0.06 * e;
      } else {
        float tightR = min(0.42, aSwirl.x * 0.20) * invE;
        drift = vec3(cos(spin) * tightR, -0.28 * invE, -0.16 * invE);
        sc = 0.64 + 0.36 * e;
      }
    } else if (uRevealMode > 7.5 && uRevealMode < 8.5) {
      // Floral Heart: warm rhythmic pulse expansion from heart core
      float pulseScale = 1.0 + 0.09 * sin(e * 6.28318) * invE;
      drift = vec3(0.0, -0.18 * invE, -0.20 * invE);
      sc = (0.52 + 0.48 * e) * pulseScale;
    } else if (uRevealMode > 8.5) {
      // Crescent & Lanterns: gentle hanging drop from sky with slight sway
      drift = vec3(sin(invE * 4.5 + aPos.x * 3.0) * 0.14 * invE, 0.44 * invE, -0.08 * invE);
      sc = 0.88 + 0.12 * e;
    } else {
      // Tulip Bouquet: upward stem growth & graceful bud unfurl
      float tightR = min(0.46, aSwirl.x * 0.20) * invE;
      drift = vec3(cos(spin) * tightR * 0.55, -0.34 * invE, -0.14 * invE);
      sc = 0.72 + 0.28 * e;
    }

    worldPos = mix(worldPos * sc + drift, worldPos, e);
  }

  // ── 4) Perspective projection (exact butterfly camera & framing) ──
  vec3 camPos = vec3(0.0, 0.04, 3.35);
  vec3 rel = worldPos - camPos;
  float depth = -rel.z;
  float fovScale = 2.05 / max(0.4, depth);
  vec2 ndc = vec2(rel.x * fovScale * uAspect.x, rel.y * fovScale * uAspect.y);
  ndc.y += 0.04;

  gl_Position = vec4(ndc, clamp((depth - 1.2) / 5.0, -0.95, 0.95), 1.0);

  // ── 5) Butterfly-engine 3D normal shading with TRUE natural material colors ──
  vec3 V = normalize(camPos - worldPos);
  vec3 N = worldNorm;
  float facing = dot(N, V);
  bool backSide = facing < 0.0;
  if (backSide) N = -N;

  vec3 L1 = normalize(vec3(-0.46, 0.74, 0.50));
  vec3 L2 = normalize(vec3(0.68, -0.22, -0.45));
  vec3 H1 = normalize(L1 + V);

  float diff = max(dot(N, L1), 0.0);
  float rimBack = pow(max(dot(N, L2), 0.0), 2.1);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  float spec = pow(max(dot(N, H1), 0.0), 30.0);

  // Subtle viewing-angle sheen shifting toward the object's OWN brighter tone
  float irid = pow(max(dot(N, V), 0.0), 0.85);
  vec3 selfBright = mix(aColor, vec3(1.0, 0.96, 0.91), 0.42);
  vec3 warmGold = mix(uAccent, vec3(1.0, 0.86, 0.52), 0.50);

  vec3 baseCol = aColor;
  vec3 col = baseCol;
  float alphaMul = 1.0;

  if (matKind < 0.5) {
    // High-contrast velvety botanical shading matching the Python reference scripts:
    // deep crimson/plum inner crevices vs sunlit warm-cream curled outer edges
    float baseAO = pow(clamp(smoothstep(0.04, 0.68, uShade), 0.001, 1.0), 1.32);
    vec3 deepCore = baseCol * vec3(0.24, 0.17, 0.21);
    vec3 midRich = mix(baseCol, selfBright, irid * 0.20);
    col = mix(deepCore, midRich, 0.18 + 0.82 * baseAO);
    col *= (0.34 + 0.86 * diff);
    col += mix(baseCol, vec3(1.0, 0.95, 0.88), 0.58) * fresnel * 0.42;
    col += vec3(1.0, 0.97, 0.92) * spec * 0.28;
    col += baseCol * rimBack * 0.18;
    if (backSide) col *= 0.62;
  } else if (matKind < 1.5) {
    // Crisp hair-fine luminous veins / silk threads / delicate stamens
    float rootFade = smoothstep(0.03, 0.24, uShade);
    vec3 veinBright = mix(baseCol, vec3(1.0, 0.97, 0.94), 0.52);
    col = mix(baseCol * 0.45, veinBright, rootFade);
    col *= (0.64 + 0.58 * diff);
    col += vec3(1.0, 0.98, 0.95) * spec * 0.54;
  } else if (matKind < 2.5) {
    // Real translucent glass dome / crystal vase / pleated organza / glossy cellophane
    float gEdge = pow(1.0 - max(dot(N, V), 0.0), 1.55);
    col = baseCol * (0.28 + 0.86 * gEdge) + vec3(0.96, 0.98, 1.0) * spec * 0.98;
    alphaMul = clamp(0.16 + 0.64 * gEdge + spec * 0.48, 0.12, 0.90);
  } else if (matKind < 3.5) {
    // Glossy satin ribbon with crisp woven silk highlights & deep folded shadows
    float sSpec = pow(max(dot(N, H1), 0.0), 20.0);
    col = mix(baseCol * 0.26, baseCol, 0.26 + 0.74 * uShade);
    col *= (0.44 + 0.84 * diff);
    col += mix(baseCol, vec3(1.0, 0.96, 0.88), 0.60) * (sSpec * 0.88 + fresnel * 0.46);
  } else if (matKind < 4.5) {
    // Emissive pollen / firefly glints / lantern candle flame / gold seed tips
    float flick = 0.94 + 0.10 * sin(uTime * 5.2 + ptSeed * 18.0);
    col = mix(baseCol, vec3(1.0, 0.98, 0.88), smoothstep(0.28, 0.92, diff) * 0.44) * 1.24 * flick;
  } else {
    // Razor-thin luminous rim edge highlight along curled petals & paper borders
    col = mix(baseCol, vec3(1.0, 0.97, 0.92), 0.68) * (1.06 + 0.34 * fresnel);
  }

  // ── 6) Video 3 daisy moonlight ↔ golden dusk directional light sweep ──
  if (uMotionMode > 5.5) {
    float dusk = 0.5 + 0.5 * sin((uTime - 2.0) * 0.52);
    float pool = exp(-((worldPos.x - 0.10) * (worldPos.x - 0.10) + (worldPos.y - 0.22) * (worldPos.y - 0.22)) * 1.45);
    vec3 warmTone = vec3(1.08, 0.80, 0.42);
    vec3 coolTone = vec3(0.86, 0.92, 1.05);
    col *= mix(coolTone, warmTone, dusk * (0.48 + 0.52 * pool));
  } else {
    // Soft cinematic diagonal light sweep across petals (active after 5s)
    float sweepOn = smoothstep(4.2, 6.2, uTime);
    if (sweepOn > 0.01 && isStatic < 0.5) {
      float sPos = mod(uTime * 0.52, 4.0) - 2.0;
      float sDist = (worldPos.x * 0.72 + worldPos.y * 0.69 - sPos) / 0.22;
      float sweep = exp(-sDist * sDist) * sweepOn;
      col += mix(baseCol, vec3(1.0, 0.96, 0.88), 0.45) * sweep * (matKind < 0.5 ? 0.22 : 0.36);
    }
  }

  // ── 7) Delicate golden glint while unfolding during reveal ──
  if (e < 0.999) {
    float trailGlow = (1.0 - e) * 0.42;
    col = mix(col, mix(baseCol * 1.18, warmGold, ptSeed * 0.38), trailGlow * 0.35);
  }

  vColor = clamp(col, 0.0, 1.32);
  vMatKind = matKind;
  float petFade = (grp > 11.5 && grp < 12.5) ? smoothstep(1.6, 3.8, uTime) * 0.92 : 1.0;
  float swarmFade = (grp > 10.5 && grp < 11.5) ? smoothstep(0.6, 2.2, uTime) : 1.0;
  vAlpha = (0.45 + 0.55 * e) * smoothstep(0.0, 0.28, uTime) * alphaMul * petFade * swarmFade;

  float sizeBoost = matKind > 1.5 && matKind < 2.5
    ? mix(1.05, 1.45, e)
    : (matKind > 0.5 && matKind < 1.5) || matKind > 4.5
      ? mix(1.10, 1.62, e)
      : mix(1.15, 1.80, e);
  gl_PointSize = aStyle.z * sizeBoost * (0.86 + 0.18 * fovScale * 0.65);
}
`;

// Solid watertight triangle mesh fragment shader — ZERO pinholes, ZERO circular discard!
const MESH_FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
varying float vMatKind;

void main() {
  bool isGlass = (vMatKind > 1.5 && vMatKind < 2.5);
  gl_FragColor = vec4(vColor, isGlass ? vAlpha : 1.0);
}
`;

const SCENE_FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
varying float vMatKind;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  bool isGlass = (vMatKind > 1.5 && vMatKind < 2.5);
  float dotTex = 0.92 + 0.10 * (1.0 - r * r);
  if (isGlass) {
    float gEdge = smoothstep(1.0, 0.25, r);
    gl_FragColor = vec4(vColor * dotTex, gEdge * vAlpha);
  } else {
    float edge = smoothstep(1.0, 0.35, r);
    gl_FragColor = vec4(vColor * dotTex, max(edge * vAlpha, vAlpha * 0.85));
  }
}
`;

const DUST_VERT = `
attribute vec4 aDust;
uniform float uTime;
uniform float uSpanRatio;
varying float vAlpha;
varying float vWarm;

void main() {
  float speedMul = 0.70 + aDust.z * 0.60;
  float life = mod(aDust.x + uTime * 0.12 * speedMul, 1.0);
  float x = (aDust.y * 2.0 - 1.0) + sin(life * 10.0 + aDust.z * 6.283) * 0.06;
  float yFull = life * uSpanRatio;
  float ndcY = 1.0 - yFull * 2.0;
  gl_Position = vec4(x, ndcY, -0.5, 1.0);

  float fade = smoothstep(0.0, 1.2, uTime);
  float env = sin(life * 3.14159);
  float clipMask = yFull <= 1.02 ? 1.0 : 0.0;
  vAlpha = env * fade * clipMask * 0.85;
  vWarm = aDust.z;
  gl_PointSize = aDust.w * (0.9 + 0.35 * sin(uTime * 3.0 + aDust.x * 20.0));
}
`;

const DUST_FRAG = `
precision mediump float;
uniform vec3 uDustColor;
varying float vAlpha;
varying float vWarm;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float glow = exp(-r * r * 3.4);
  vec3 col = mix(uDustColor, vec3(1.0, 0.88, 0.56), 0.55 + 0.35 * vWarm);
  gl_FragColor = vec4(col * glow * 1.15, vAlpha * glow);
}
`;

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

const BLUR_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;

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

/* ─────────────────────────── SHARED WEBGL CONTEXT ─────────────────────────── */

interface Fbo {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
  depth?: WebGLRenderbuffer;
}

interface UniversalPipeline {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  quadBuf: WebGLBuffer;
  progBg: WebGLProgram;
  progStar: WebGLProgram;
  progScene: WebGLProgram;
  progMesh: WebGLProgram;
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
  sceneBuf: WebGLBuffer;
  meshOpaqueBuf: WebGLBuffer;
  meshGlassBuf: WebGLBuffer;
  starBuf: WebGLBuffer;
  dustBuf: WebGLBuffer;
  atlasTex: WebGLTexture;
  dustVerts: Float32Array;
  dustSeedData: Float32Array;
  starVerts: Float32Array;
  activeKey: string;
  activeSpec: SceneBuildSpec | null;
}

let uniPl: UniversalPipeline | null = null;
let uniUnavailable = false;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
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

function link(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`WebGL link error: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

function makeFbo(gl: WebGLRenderingContext, w: number, h: number, withDepth = false): Fbo {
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

function ensurePipeline(): UniversalPipeline | null {
  if (uniUnavailable) return null;
  if (uniPl) return uniPl;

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
      uniUnavailable = true;
      return null;
    }

    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const rng = makeRng(4049);
    const starCount = 900;
    const starVerts = new Float32Array(starCount * 5);
    for (let i = 0; i < starCount; i++) {
      starVerts[i * 5 + 0] = rng.rand() * 2 - 1;
      starVerts[i * 5 + 1] = rng.rand() * 2 - 1;
      starVerts[i * 5 + 2] = 0.8 + rng.rand() * 1.4;
      starVerts[i * 5 + 3] = rng.rand() * Math.PI * 2;
      starVerts[i * 5 + 4] = rng.rand();
    }
    const starBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, starVerts, gl.STATIC_DRAW);

    const dustCount = 1400;
    const dustVerts = new Float32Array(dustCount * 4);
    const dustSeedData = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const lo = rng.rand();
      const xn = rng.rand();
      const sp = rng.rand();
      dustVerts[i * 4 + 0] = lo;
      dustVerts[i * 4 + 1] = xn;
      dustVerts[i * 4 + 2] = sp;
      dustVerts[i * 4 + 3] = 1.1 + rng.rand() * 1.5;
      dustSeedData[i * 3 + 0] = lo;
      dustSeedData[i * 3 + 1] = xn;
      dustSeedData[i * 3 + 2] = sp;
    }
    const dustBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
    gl.bufferData(gl.ARRAY_BUFFER, dustVerts, gl.STATIC_DRAW);

    const sceneBuf = gl.createBuffer()!;
    const meshOpaqueBuf = gl.createBuffer()!;
    const meshGlassBuf = gl.createBuffer()!;

    uniPl = {
      canvas,
      gl,
      quadBuf,
      progBg: link(gl, FULLSCREEN_VERT, BG_FRAG),
      progStar: link(gl, STAR_VERT, STAR_FRAG),
      progScene: link(gl, SCENE_VERT, SCENE_FRAG),
      progMesh: link(gl, SCENE_VERT, MESH_FRAG),
      progDust: link(gl, DUST_VERT, DUST_FRAG),
      progBright: link(gl, FULLSCREEN_VERT, BRIGHT_FRAG),
      progBlur: link(gl, FULLSCREEN_VERT, BLUR_FRAG),
      progComp: link(gl, FULLSCREEN_VERT, COMPOSITE_FRAG),
      fboScene: makeFbo(gl, REF_W, REF_ART, true),
      fboBright: makeFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboTightPing: makeFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboTightPong: makeFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboWidePing: makeFbo(gl, REF_W >> 2, REF_ART >> 2),
      fboWidePong: makeFbo(gl, REF_W >> 2, REF_ART >> 2),
      sceneBuf,
      meshOpaqueBuf,
      meshGlassBuf,
      starBuf,
      dustBuf,
      atlasTex: createAsciiAtlasTexture(gl),
      dustVerts,
      dustSeedData,
      starVerts,
      activeKey: '',
      activeSpec: null,
    };
    return uniPl;
  } catch (err) {
    console.warn('Universal WebGL init failed:', err);
    uniUnavailable = true;
    return null;
  }
}

function drawQuad(gl: WebGLRenderingContext, prog: WebGLProgram, quadBuf: WebGLBuffer) {
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  const loc = gl.getAttribLocation(prog, 'aQuad');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

const sceneCache = new Map<string, SceneBuildSpec>();

export function renderWebGLSceneFrame(
  targetCtx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW: number,
  targetH: number,
  sourceCodeForScroll: string,
  builderFn: (cfg: AnimationConfig) => SceneBuildSpec
): boolean {
  const pl = ensurePipeline();
  if (!pl) return false;

  const { palette } = config;
  const key = `${config.template}|${config.seed}|${palette.primary}|${palette.secondary}|${palette.accent}|${palette.leaf}|${palette.wrap}|${palette.ribbon}|${palette.bgBase}|${palette.bgGlow}`;

  let spec = sceneCache.get(key);
  if (!spec) {
    spec = builderFn(config);
    if (sceneCache.size > 5) sceneCache.clear();
    sceneCache.set(key, spec);
  }

  const { gl } = pl;
  if (pl.activeKey !== key) {
    gl.bindBuffer(gl.ARRAY_BUFFER, pl.sceneBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spec.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, pl.meshOpaqueBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spec.meshOpaqueVerts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, pl.meshGlassBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spec.meshGlassVerts, gl.STATIC_DRAW);
    pl.activeKey = key;
    pl.activeSpec = spec;
  }

  const now = Math.max(0, seconds) * config.speed;
  const showCodeScroll = config.showCodeScroll !== false;
  const bgBase = hexToRgbF(palette.bgBase);
  const bgGlow = hexToRgbF(palette.bgGlow);

  // ── PASS 1: 3D Scene FBO with hardware DEPTH_TEST (pure #000000 clear) ──
  gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboScene.fb);
  gl.viewport(0, 0, REF_W, REF_ART);
  gl.depthMask(true);
  gl.clearColor(0.0, 0.0, 0.0, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const primary = hexToRgbF(palette.primary);
  const secondary = hexToRgbF(palette.secondary);
  const accent = hexToRgbF(palette.accent);

  // Background halo & atmospheric mist/rays
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.disable(gl.BLEND);
  gl.useProgram(pl.progBg);
  gl.uniform3f(gl.getUniformLocation(pl.progBg, 'uBgBase'), bgBase.r, bgBase.g, bgBase.b);
  gl.uniform3f(gl.getUniformLocation(pl.progBg, 'uBgGlow'), bgGlow.r, bgGlow.g, bgGlow.b);
  gl.uniform3f(gl.getUniformLocation(pl.progBg, 'uPrimary'), primary.r, primary.g, primary.b);
  gl.uniform3f(gl.getUniformLocation(pl.progBg, 'uSecondary'), secondary.r, secondary.g, secondary.b);
  gl.uniform1f(gl.getUniformLocation(pl.progBg, 'uTime'), now);
  gl.uniform1f(gl.getUniformLocation(pl.progBg, 'uBgMode'), spec.bgMode ?? 0);
  drawQuad(gl, pl.progBg, pl.quadBuf);

  // Twinkling stars
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(pl.progStar);
  gl.uniform1f(gl.getUniformLocation(pl.progStar, 'uTime'), now);
  gl.bindBuffer(gl.ARRAY_BUFFER, pl.starBuf);
  const sStride = 20;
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
  gl.drawArrays(gl.POINTS, 0, Math.min(900, spec.starCount));
  gl.disableVertexAttribArray(sPos);
  gl.disableVertexAttribArray(sSize);
  gl.disableVertexAttribArray(sPhase);
  gl.disableVertexAttribArray(sTint);

  const mMode =
    spec.motionMode === 'lantern'
      ? 1
      : spec.motionMode === 'pond'
        ? 2
        : spec.motionMode === 'butterflySwarm'
          ? 3
          : spec.motionMode === 'dome'
            ? 4
            : spec.motionMode === 'peonyButterflies'
              ? 5
              : spec.motionMode === 'daisyLight'
                ? 6
                : 0;
  const anc = spec.anchors;
  const hStride = FLOATS_PER_VERT * 4;

  const drawSceneProg = (prog: WebGLProgram, buf: WebGLBuffer, mode: number, count: number) => {
    if (count <= 0) return;
    gl.useProgram(prog);
    gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), now);
    gl.uniform2f(gl.getUniformLocation(prog, 'uAspect'), REF_ART / REF_W, 1.0);
    gl.uniform2f(gl.getUniformLocation(prog, 'uMotionAmp'), spec.swayAmp, spec.yawAmp);
    gl.uniform3f(gl.getUniformLocation(prog, 'uPrimary'), primary.r, primary.g, primary.b);
    gl.uniform3f(gl.getUniformLocation(prog, 'uSecondary'), secondary.r, secondary.g, secondary.b);
    gl.uniform3f(gl.getUniformLocation(prog, 'uAccent'), accent.r, accent.g, accent.b);
    gl.uniform1f(gl.getUniformLocation(prog, 'uMotionMode'), mMode);
    gl.uniform1f(gl.getUniformLocation(prog, 'uRevealMode'), spec.revealMode ?? 0.0);
    for (let i = 0; i < 7; i++) {
      const ax = anc && anc.length > i * 3 + 2 ? anc[i * 3] : 0;
      const ay = anc && anc.length > i * 3 + 2 ? anc[i * 3 + 1] : 0;
      const az = anc && anc.length > i * 3 + 2 ? anc[i * 3 + 2] : 0;
      gl.uniform3f(gl.getUniformLocation(prog, `uAnchor${i}`), ax, ay, az);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aNorm = gl.getAttribLocation(prog, 'aNormal');
    const aCol = gl.getAttribLocation(prog, 'aColor');
    const aMeta = gl.getAttribLocation(prog, 'aMeta');
    const aStyle = gl.getAttribLocation(prog, 'aStyle');
    const aSwirl = gl.getAttribLocation(prog, 'aSwirl');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, hStride, 0);
    gl.enableVertexAttribArray(aNorm);
    gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, hStride, 12);
    gl.enableVertexAttribArray(aCol);
    gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, hStride, 24);
    gl.enableVertexAttribArray(aMeta);
    gl.vertexAttribPointer(aMeta, 3, gl.FLOAT, false, hStride, 36);
    gl.enableVertexAttribArray(aStyle);
    gl.vertexAttribPointer(aStyle, 3, gl.FLOAT, false, hStride, 48);
    gl.enableVertexAttribArray(aSwirl);
    gl.vertexAttribPointer(aSwirl, 3, gl.FLOAT, false, hStride, 60);

    gl.drawArrays(mode, 0, count);

    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aNorm);
    gl.disableVertexAttribArray(aCol);
    gl.disableVertexAttribArray(aMeta);
    gl.disableVertexAttribArray(aStyle);
    gl.disableVertexAttribArray(aSwirl);
  };

  // 1) Watertight solid opaque 3D triangle meshes (two-sided, ZERO pinholes!)
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  drawSceneProg(pl.progMesh, pl.meshOpaqueBuf, gl.TRIANGLES, spec.meshOpaqueCount);

  // 2) Crisp point details (hair-fine silk threads, stamens, sparkles, baby's breath, pollen, falling petals)
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  drawSceneProg(pl.progScene, pl.sceneBuf, gl.POINTS, spec.vertCount);

  // 3) Translucent glass vases, crystal dome, organza & pleated cellophane wrap meshes
  gl.depthMask(false);
  drawSceneProg(pl.progMesh, pl.meshGlassBuf, gl.TRIANGLES, spec.meshGlassCount);

  // Floating & falling golden dust (top art portion)
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(pl.progDust);
  gl.uniform1f(gl.getUniformLocation(pl.progDust, 'uTime'), now);
  gl.uniform1f(gl.getUniformLocation(pl.progDust, 'uSpanRatio'), showCodeScroll ? REF_H / REF_ART : 1.0);
  gl.uniform3f(gl.getUniformLocation(pl.progDust, 'uDustColor'), spec.dustColor.r, spec.dustColor.g, spec.dustColor.b);
  gl.bindBuffer(gl.ARRAY_BUFFER, pl.dustBuf);
  const dLoc = gl.getAttribLocation(pl.progDust, 'aDust');
  gl.enableVertexAttribArray(dLoc);
  gl.vertexAttribPointer(dLoc, 4, gl.FLOAT, false, 16, 0);
  const dustLimit = Math.min(1400, Math.round((config.particleCount / 84) * 1400));
  gl.drawArrays(gl.POINTS, 0, Math.max(0, dustLimit));
  gl.disableVertexAttribArray(dLoc);
  gl.disable(gl.BLEND);

  // ── PASS 2: Thresholded bright-pass extract (exact butterfly threshold) ──
  if (config.showGlow) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboBright.fb);
    gl.viewport(0, 0, pl.fboBright.w, pl.fboBright.h);
    gl.useProgram(pl.progBright);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pl.fboScene.tex);
    gl.uniform1i(gl.getUniformLocation(pl.progBright, 'uTex'), 0);
    gl.uniform1f(gl.getUniformLocation(pl.progBright, 'uThreshold'), 0.32);
    drawQuad(gl, pl.progBright, pl.quadBuf);

    // Tight Gaussian blur (half-res)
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

    // Wide Gaussian blur (quarter-res, 2 passes)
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

  // ── PASS 4: Composite to canvas ──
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
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uStyleHint'), spec.styleHint ?? 3.0);
  const kUv = spec.knotUv ?? [0.5, 0.28];
  gl.uniform2f(gl.getUniformLocation(pl.progComp, 'uKnotUv'), kUv[0], kUv[1]);
  const bTint = spec.bloomTint ?? [1.0, 0.80, 0.72];
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uBloomTint'), bTint[0], bTint[1], bTint[2]);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uGlowGain'), spec.glowGain ?? 1.12);
  const spTint = spec.sparkleTint ?? [1.0, 0.94, 0.88];
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uSparkleTint'), spTint[0], spTint[1], spTint[2]);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uSparkleGain'), spec.sparkleGain ?? 1.05);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uScanMode'), spec.scanMode ?? 0.0);
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uFadeColor'), 0.0, 0.0, 0.0);
  drawQuad(gl, pl.progComp, pl.quadBuf);
  gl.flush();

  // ── Final 720×1280 2D Composition ──
  targetCtx.save();
  targetCtx.fillStyle = '#000000';
  targetCtx.fillRect(0, 0, targetW, targetH);

  const dustRgb = hexToRgb(mixColor(palette.accent, '#ffd68a', 0.55));
  const dustFade = Math.max(0, Math.min(1, now / 1.2));
  const dustSmooth = dustFade * dustFade * (3 - 2 * dustFade);

  if (showCodeScroll) {
    const fitScale = Math.min(targetW / REF_W, targetH / REF_H);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;

    targetCtx.save();
    targetCtx.translate(ox, oy);
    targetCtx.scale(fitScale, fitScale);

    targetCtx.drawImage(pl.canvas, 0, 0, REF_W, REF_ART);

    // Per-template living atmospheric effects matching diamondart.dev videos
    drawTemplateOverlay(
      targetCtx,
      REF_W,
      REF_ART,
      now,
      spec.effectMode ?? 0,
      spec.overlayAccent ?? palette.accent,
      spec.overlaySecondary ?? palette.secondary,
      config.seed
    );

    if (config.titleText.trim()) {
      const tNorm = Math.max(0, Math.min(1, (now - 2.0) / 1.6));
      const ta = tNorm * tNorm * (3 - 2 * tNorm);
      if (ta > 0.01) {
        targetCtx.save();
        targetCtx.globalAlpha = ta;
        targetCtx.textAlign = 'center';
        targetCtx.font = '600 32px "Readex Pro", "IBM Plex Sans Arabic", sans-serif';
        targetCtx.fillStyle = palette.accent;
        targetCtx.shadowColor = palette.secondary;
        targetCtx.shadowBlur = 16;
        targetCtx.fillText(config.titleText.trim(), REF_W / 2, 66);
        targetCtx.restore();
      }
    }

    // Exact video-matched crisp terminal code block (bold header, divider, muted gray line numbers, silver Python, blinking white cursor)
    const nameLabel = config.signature.trim() || 'ahm3d.dev';
    drawCodeTerminal(targetCtx, REF_W, REF_H, REF_ART, seconds, nameLabel, sourceCodeForScroll);

    // Continuous full-frame falling golden dust over code area
    if (dustSmooth > 0.005) {
      const ds = pl.dustSeedData;
      for (let i = 0; i < dustLimit; i++) {
        const lifeOff = ds[i * 3];
        const xNorm = ds[i * 3 + 1];
        const spdSeed = ds[i * 3 + 2];
        const life = (lifeOff + now * 0.12 * (0.70 + spdSeed * 0.60)) % 1;
        const dy = life * REF_H;
        if (dy >= REF_ART) {
          const dx = (xNorm * 2 - 1 + Math.sin(life * 10 + spdSeed * 6.283) * 0.06) * 0.5 * REF_W + REF_W * 0.5;
          const alpha = Math.sin(life * Math.PI) * dustSmooth * 0.72;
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
    targetCtx.save();
    targetCtx.translate(ox, oy);
    targetCtx.scale(fitScale, fitScale);
    drawTemplateOverlay(
      targetCtx,
      REF_W,
      REF_ART,
      now,
      spec.effectMode ?? 0,
      spec.overlayAccent ?? palette.accent,
      spec.overlaySecondary ?? palette.secondary,
      config.seed
    );
    targetCtx.restore();

    if (config.titleText.trim()) {
      const tNorm = Math.max(0, Math.min(1, (now - 2.0) / 1.6));
      const ta = tNorm * tNorm * (3 - 2 * tNorm);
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
      targetCtx.fillStyle = 'rgba(235, 238, 246, 0.85)';
      targetCtx.fillText(config.signature.trim(), targetW / 2, targetH - Math.max(26, targetH * 0.045));
      targetCtx.restore();
    }
  }

  targetCtx.restore();
  return true;
}

/* ─────────────────────────── Per-Template Atmospheric Overlays ─────────────────────────── */

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function drawCrossFlare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  arm: number,
  color: string,
  alpha: number
) {
  if (alpha < 0.03 || arm < 2) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, arm * 0.72);
  g.addColorStop(0, `rgba(255,250,245,${Math.min(1, alpha).toFixed(3)})`);
  g.addColorStop(0.28, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, arm * 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(255,250,245,${Math.min(1, alpha * 0.92).toFixed(3)})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x - arm, y);
  ctx.lineTo(x + arm, y);
  ctx.moveTo(x, y - arm);
  ctx.lineTo(x, y + arm);
  ctx.stroke();
  ctx.restore();
}

function drawTemplateOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sec: number,
  mode: number,
  accent: string,
  secondary: string,
  seed: number
): void {
  const fade = Math.max(0, Math.min(1, (sec - 0.6) / 2.2));
  const fadeSmooth = fade * fade * (3 - 2 * fade);
  if (fadeSmooth <= 0.01) return;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const TAU = Math.PI * 2;

  if (mode === 0) {
    // 0: Tulip Bouquet — warm diagonal golden sunbeams + floating coral-gold petals
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const a = 0.28 + i * 0.14 + Math.sin(sec * 0.4 + i) * 0.03;
      const g = ctx.createLinearGradient(0, 0, Math.cos(a) * w * 1.15, Math.sin(a) * h * 1.1);
      g.addColorStop(0, `rgba(255,214,152,${(0.11 * fadeSmooth).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(255,168,128,${(0.035 * fadeSmooth).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-40, -20);
      ctx.lineTo(Math.cos(a - 0.055) * w * 1.25, Math.sin(a - 0.055) * h * 1.15);
      ctx.lineTo(Math.cos(a + 0.055) * w * 1.25, Math.sin(a + 0.055) * h * 1.15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    for (let i = 0; i < 16; i++) {
      const s = seed * 13 + i * 7.1;
      const x = (hash1(s) * 0.9 + 0.05 + Math.sin(sec * 0.7 + i) * 0.035) * w;
      const y = ((hash1(s + 3) + sec * (0.032 + hash1(s + 5) * 0.025)) % 1) * h;
      const tw = Math.pow(0.5 + 0.5 * Math.cos(sec * 2.1 + i * 1.7), 6);
      drawCrossFlare(ctx, x, y, 7 + 10 * tw, accent, tw * 0.72 * fadeSmooth);
    }
  } else if (mode === 1) {
    // 1: Sunflower — rising golden pollen firefly arcs + warm amber bokeh halo
    const cx = w * 0.49;
    const cy = h * 0.43;
    const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.44);
    glow.addColorStop(0, `rgba(255,198,66,${(0.11 * fadeSmooth).toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(255,148,28,${(0.045 * fadeSmooth).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.44, 0, TAU);
    ctx.fill();

    for (let i = 0; i < 24; i++) {
      const s = seed * 17 + i * 9.3;
      const t = (hash1(s) + sec * (0.09 + hash1(s + 2) * 0.08)) % 1;
      const ang = hash1(s + 4) * TAU + t * 2.4;
      const dist = (0.08 + 0.36 * (1 - t * 0.45)) * w;
      const x = cx + Math.cos(ang) * dist;
      const y = cy + Math.sin(ang) * dist * 0.75 + (0.5 - t) * 140;
      const pulse = Math.sin(t * Math.PI);
      ctx.globalAlpha = pulse * 0.85 * fadeSmooth;
      ctx.fillStyle = i % 3 === 0 ? '#fff5c2' : '#ffbf48';
      ctx.beginPath();
      ctx.arc(x, y, 1.4 + hash1(s + 7) * 2.2, 0, TAU);
      ctx.fill();
      if (i % 5 === 0) {
        drawCrossFlare(ctx, x, y, 12 * pulse, '#ffd66b', pulse * 0.78 * fadeSmooth);
      }
    }
  } else if (mode === 2) {
    // 2: Orchid Crystal Vase — cool prismatic refractions & diamond 4-point glints
    for (let i = 0; i < 18; i++) {
      const s = seed * 19 + i * 5.7;
      const x = (0.20 + hash1(s) * 0.60) * w;
      const y = (0.14 + hash1(s + 2) * 0.72) * h;
      const tw = Math.pow(0.5 + 0.5 * Math.cos(sec * (2.0 + hash1(s + 4) * 1.4) + i * 2.1), 9);
      const col = i % 2 === 0 ? 'rgba(170,232,255,0.45)' : 'rgba(235,190,255,0.42)';
      drawCrossFlare(ctx, x, y, 10 + 18 * tw, col, tw * 0.92 * fadeSmooth);
    }
    // Delicate prismatic streak gliding across crystal vase
    const sweepX = ((sec * 95) % (w * 1.4)) - w * 0.2;
    const sg = ctx.createLinearGradient(sweepX - 45, 0, sweepX + 45, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0)');
    sg.addColorStop(0.5, `rgba(180,235,255,${(0.11 * fadeSmooth).toFixed(3)})`);
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(w * 0.28, h * 0.56, w * 0.44, h * 0.30);
  } else if (mode === 3) {
    // 3: Stargazer Lily — curling crimson-pink silk-smoke ribbons + white flares
    ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const t = sec * (0.34 + (i % 4) * 0.08) + i * 0.85;
      const pulse = (0.32 + 0.68 * (0.5 + 0.5 * Math.sin(t * 1.3))) * fadeSmooth;
      const cx = w * (0.48 + Math.sin(i * 1.7) * 0.12);
      const cy = h * (0.42 + Math.cos(i * 1.3) * 0.14);
      const rx = w * (0.20 + hash1(i * 3.1) * 0.24);
      const ry = h * (0.11 + hash1(i * 5.3) * 0.18);
      ctx.beginPath();
      for (let k = 0; k <= 26; k++) {
        const u = k / 26;
        const a = t * 0.55 + u * 2.5;
        const px = cx + Math.cos(a) * rx * (1 + 0.16 * Math.sin(2.1 * a + t * 0.4));
        const py = cy + Math.sin(a * 1.1) * ry;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = i % 2 === 0 ? accent : secondary;
      ctx.globalAlpha = pulse * 0.14;
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.globalAlpha = pulse * 0.55;
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const s = seed * 11 + i * 6.3;
      const tw = Math.pow(0.5 + 0.5 * Math.cos(sec * 2.3 + i * 1.9), 10);
      drawCrossFlare(ctx, (0.22 + hash1(s) * 0.56) * w, (0.18 + hash1(s + 2) * 0.54) * h, 14 + 14 * tw, 'rgba(255,190,220,0.45)', tw * fadeSmooth);
    }
  } else if (mode === 4) {
    // 4: Lavender Bouquet — sweeping violet shimmer veil + rising lavender pollen
    const waveX = (0.5 + 0.42 * Math.sin(sec * 0.72)) * w;
    const vg = ctx.createRadialGradient(waveX, h * 0.36, 12, waveX, h * 0.36, w * 0.36);
    vg.addColorStop(0, `rgba(198,162,255,${(0.11 * fadeSmooth).toFixed(3)})`);
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.arc(waveX, h * 0.36, w * 0.36, 0, TAU);
    ctx.fill();

    for (let i = 0; i < 28; i++) {
      const s = seed * 23 + i * 4.9;
      const life = (hash1(s) + sec * (0.045 + hash1(s + 1) * 0.04)) % 1;
      const x = (0.15 + hash1(s + 3) * 0.70 + Math.sin(sec * 0.9 + i) * 0.04) * w;
      const y = (1 - life) * h * 0.92;
      ctx.globalAlpha = Math.sin(life * Math.PI) * 0.72 * fadeSmooth;
      ctx.fillStyle = i % 2 === 0 ? '#dfd0ff' : '#c09bff';
      ctx.beginPath();
      ctx.arc(x, y, 1.3 + hash1(s + 5) * 1.9, 0, TAU);
      ctx.fill();
    }
  } else if (mode === 5) {
    // 5: Daisy Bouquet — gentle warm dusk ↔ moonlight glow pool + soft sparkle specks
    const dusk = 0.5 + 0.5 * Math.sin((sec - 2.0) * 0.52);
    const pool = ctx.createRadialGradient(w * 0.52, h * 0.38, 12, w * 0.52, h * 0.38, w * 0.48);
    pool.addColorStop(
      0,
      dusk > 0.5
        ? `rgba(255,212,120,${(0.08 * fadeSmooth).toFixed(3)})`
        : `rgba(182,212,255,${(0.08 * fadeSmooth).toFixed(3)})`
    );
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(w * 0.52, h * 0.38, w * 0.48, 0, TAU);
    ctx.fill();

    for (let i = 0; i < 16; i++) {
      const s = seed * 31 + i * 8.1;
      const tw = Math.pow(0.5 + 0.5 * Math.cos(sec * 1.9 + i * 2.4), 8);
      drawCrossFlare(ctx, (0.20 + hash1(s) * 0.60) * w, (0.16 + hash1(s + 2) * 0.56) * h, 9 + 11 * tw, dusk > 0.5 ? 'rgba(255,220,140,0.45)' : 'rgba(205,228,255,0.45)', tw * 0.85 * fadeSmooth);
    }
  } else if (mode === 6) {
    // 6: Lotus Pond — expanding shimmering teal-gold water ripples + lotus fireflies
    const cx = w * 0.5;
    const cy = h * 0.64;
    for (let i = 0; i < 4; i++) {
      const phase = ((sec * 0.28 + i * 0.25) % 1);
      const rx = w * (0.10 + phase * 0.36);
      const ry = rx * 0.24;
      ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.30 * fadeSmooth;
      ctx.strokeStyle = i % 2 === 0 ? '#7de8d8' : '#ffe09e';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
      ctx.stroke();
    }
    for (let i = 0; i < 20; i++) {
      const s = seed * 29 + i * 6.7;
      const x = (0.14 + hash1(s) * 0.72 + Math.sin(sec * 0.75 + i) * 0.04) * w;
      const y = (0.30 + hash1(s + 3) * 0.52 + Math.cos(sec * 0.65 + i) * 0.03) * h;
      const glow = Math.pow(0.5 + 0.5 * Math.sin(sec * 2.2 + i * 1.9), 3);
      drawCrossFlare(ctx, x, y, 7 + 8 * glow, 'rgba(130,248,220,0.42)', glow * 0.72 * fadeSmooth);
    }
  } else if (mode === 7) {
    // 7: Glass Dome Rose — orbiting golden filament rings + crimson-pink silk wisps
    const cx = w * 0.5;
    const cy = h * 0.45;
    for (let i = 0; i < 3; i++) {
      const a = sec * (0.42 + i * 0.14) + i * 2.1;
      const rx = w * (0.28 + i * 0.05);
      const ry = h * (0.09 + i * 0.03);
      ctx.save();
      ctx.translate(cx, cy + (i - 1) * 34);
      ctx.rotate(Math.sin(sec * 0.35 + i) * 0.25);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, a, a + 2.2);
      ctx.strokeStyle = i === 1 ? '#ffd87a' : '#ff8fb0';
      ctx.globalAlpha = 0.48 * fadeSmooth;
      ctx.lineWidth = 1.15;
      ctx.stroke();
      const headX = Math.cos(a + 2.2) * rx;
      const headY = Math.sin(a + 2.2) * ry;
      drawCrossFlare(ctx, headX, headY, 13, 'rgba(255,214,132,0.52)', 0.9 * fadeSmooth);
      ctx.restore();
    }
  } else if (mode === 8) {
    // 8: Floral Heart — rhythmic heartbeat crimson-gold halo + rising glowing dust
    const beat = Math.pow(0.5 + 0.5 * Math.sin(sec * 3.1), 5) * 0.7 + Math.pow(0.5 + 0.5 * Math.sin(sec * 3.1 - 0.65), 8) * 0.45;
    const cx = w * 0.5;
    const cy = h * 0.46;
    const hg = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * (0.36 + beat * 0.08));
    hg.addColorStop(0, `rgba(255,95,135,${((0.08 + 0.12 * beat) * fadeSmooth).toFixed(3)})`);
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, cy, w * (0.36 + beat * 0.08), 0, TAU);
    ctx.fill();

    for (let i = 0; i < 20; i++) {
      const s = seed * 37 + i * 5.1;
      const life = (hash1(s) + sec * (0.06 + hash1(s + 2) * 0.05)) % 1;
      const x = cx + (hash1(s + 4) - 0.5) * w * 0.72 + Math.sin(life * 6 + i) * 18;
      const y = h * 0.84 - life * h * 0.72;
      const a = Math.sin(life * Math.PI) * fadeSmooth;
      drawCrossFlare(ctx, x, y, 6 + 6 * a, 'rgba(255,140,175,0.45)', a * 0.72);
    }
  } else {
    // 9: Crescent & Lanterns — warm flickering candle haloes + rising golden embers
    const centers: Array<[number, number, number]> = [
      [w * 0.25, h * 0.46, 86],
      [w * 0.50, h * 0.58, 118],
      [w * 0.75, h * 0.44, 82],
    ];
    centers.forEach(([lx, ly, rad], i) => {
      const flk = 0.82 + 0.18 * Math.sin(sec * 5.2 + i * 2.1) * Math.cos(sec * 2.7 + i);
      const lg = ctx.createRadialGradient(lx, ly, 4, lx, ly, rad * flk);
      lg.addColorStop(0, `rgba(255,222,130,${(0.20 * fadeSmooth * flk).toFixed(3)})`);
      lg.addColorStop(0.5, `rgba(255,148,48,${(0.08 * fadeSmooth * flk).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly, rad * flk, 0, TAU);
      ctx.fill();
    });
    for (let i = 0; i < 24; i++) {
      const s = seed * 41 + i * 6.9;
      const life = (hash1(s) + sec * (0.075 + hash1(s + 3) * 0.06)) % 1;
      const x = (0.14 + hash1(s + 1) * 0.72 + Math.sin(sec * 1.1 + i) * 0.03) * w;
      const y = h * 0.90 - life * h * 0.84;
      ctx.globalAlpha = Math.sin(life * Math.PI) * 0.82 * fadeSmooth;
      ctx.fillStyle = i % 2 === 0 ? '#ffe59c' : '#ffae44';
      ctx.beginPath();
      ctx.arc(x, y, 1.3 + hash1(s + 5) * 1.9, 0, TAU);
      ctx.fill();
    }
  }

  ctx.restore();
}
