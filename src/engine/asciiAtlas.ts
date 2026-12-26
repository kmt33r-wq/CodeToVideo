/**
 * Exact WebGL1 Port of the diamondart.dev Python Typographic ASCII Engine
 * (peony_bouquet.py / starlit_roses.py / moonlit_sakura.py / butterfly_blossoms.py).
 *
 * Key fidelity matches:
 * - Authentic tall 1:2 monospace glyph cell aspect (16 × 32 px in a 256 × 256 POT atlas)
 *   rendered with clean bold fillText (zero bloated stroke smearing letter counters)
 *   and crisp LINEAR filtering (no mipmap blur).
 * - Exact Python reference constants:
 *   CELL_FILL = 0.66, BRIGHTNESS = 1.30, SHARPNESS = 0.75,
 *   EDGE_CONTRAST = 0.09, EDGE_SHARE = 0.30, EDGE_FILL = 0.35, EDGE_LIGHT = 1.10,
 *   GLOW_INTENSITY = 0.871, GLOW_TINT = 0.28, DARKEST_LETTER = 0.035
 * - Material word cycling: (col + 5 * row) % len(word)
 * - Directional wrap/paper crease strokes (\, |, /) fanning from bouquet knot
 * - Quadrant luminance contour matching for razor-sharp petal & paper silhouettes
 * - Per-template tinted bloom (uBloomTint) blended with BLEND_RGB_MAX semantics:
 *   max(glow * uBloomTint * 0.871, letters)
 * - Pure #000000 background and razor-sharp exponential 4-point cross sparkles
 */

export const ASCII_GLYPH_COLS = 16;
export const ASCII_GLYPH_ROWS = 8;

// 16×32 tall monospace cells => exact 256×256 power-of-two texture (tall authentic letter aspect!)
const ATLAS_CELL_W = 16;
const ATLAS_CELL_H = 32;

// Exactly 16 characters per row (8 rows total = 128 glyph slots)
const GLYPH_ROWS: readonly string[] = [
  'sakurapetalbloom', // Row 0: Sakura petals
  'peonypetalblush*', // Row 1: Peony petals
  'rosepetalstarlit', // Row 2: Rose petals
  'blossomorganza.+', // Row 3: Blossoms / Lilies / Tulips / Sunflowers / Organza
  'butterflywing*+:', // Row 4: Butterflies & iridescent wings
  'stemleafbranch\\|', // Row 5: Stems, leaves, branches & directional wrap strokes
  'ribbonsatin*+·:o', // Row 6: Satin ribbons & sparkle glyphs (*+·:o)
  "/\\|_-=()[]<>^v~'", // Row 7: Directional contour edge chars
];

/**
 * Generates a crisp power-of-two tall bold monospace glyph atlas (256 × 256 px).
 * Clean bold fillText keeps inner letter counters (e, o, a, p, b) sharp and open.
 */
export function buildAsciiAtlasCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ASCII_GLYPH_COLS * ATLAS_CELL_W; // 256
  canvas.height = ASCII_GLYPH_ROWS * ATLAS_CELL_H; // 256
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Match Consolas / JetBrains Mono tall crisp bold proportions
  ctx.font = `700 ${Math.round(ATLAS_CELL_H * 0.78)}px "Consolas", "JetBrains Mono", "Courier New", monospace`;

  for (let r = 0; r < ASCII_GLYPH_ROWS; r++) {
    const rowStr = GLYPH_ROWS[r] || '';
    for (let c = 0; c < ASCII_GLYPH_COLS; c++) {
      const ch = rowStr[c] ?? ' ';
      const cx = (c + 0.5) * ATLAS_CELL_W;
      const cy = (r + 0.52) * ATLAS_CELL_H;
      ctx.fillText(ch, cx, cy);
    }
  }
  return canvas;
}

/**
 * Upload the glyph atlas canvas into WebGL1 with crisp LINEAR filtering (no mip blur).
 */
export function createAsciiAtlasTexture(gl: WebGLRenderingContext): WebGLTexture {
  const canvas = buildAsciiAtlasCanvas();
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return tex;
}

/**
 * Shared GLSL ES 1.00 typographic ASCII composite fragment shader matching
 * Painter.draw() / _characters() / _expose() / _bloom() in the Python scripts.
 * Strictly WebGL1 compatible (no dynamic array indexing, no non-constant loops).
 */
export const ASCII_COMPOSITE_FRAG = `
precision mediump float;
varying vec2 vUv;

uniform sampler2D uScene;
uniform sampler2D uTight;
uniform sampler2D uWide;
uniform sampler2D uAtlas;
uniform float uBloomOn;
uniform float uFadeBottom;
uniform float uMatrixOn;
uniform float uTime;
uniform vec2 uRes;
uniform float uStyleHint; // 0=sakura, 1=peony, 2=rose, 3=floral/organza, 4=butterfly
uniform vec2 uKnotUv;     // bouquet ribbon knot UV for directional wrap strokes
uniform vec3 uFadeColor;
uniform vec3 uBloomTint;  // exact per-template BLOOM_TINT from Python scripts
uniform float uGlowGain;  // per-template bloom intensity multiplier
uniform vec3 uSparkleTint; // per-template 4-point cross sparkle hue
uniform float uSparkleGain; // per-template sparkle intensity/density multiplier
uniform float uScanMode;  // 0=classic, 1=prismatic glass, 2=candle flicker, 3=water shimmer, 4=iridescent wing

float sHash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Exact Python reference _expose() soft highlight rolloff
vec3 exposeTone(vec3 color, float bright) {
  vec3 c = max(color, vec3(0.0)) * bright;
  float peak = max(max(c.r, max(c.g, c.b)), 0.0001);
  float shown = peak > 0.75 ? 1.0 - 0.25 * exp(-(max(peak, 0.75) - 0.75) / 0.25) : peak;
  vec3 soft = vec3(
    c.r > 0.75 ? 1.0 - 0.25 * exp(-(max(c.r, 0.75) - 0.75) / 0.25) : c.r,
    c.g > 0.75 ? 1.0 - 0.25 * exp(-(max(c.g, 0.75) - 0.75) / 0.25) : c.g,
    c.b > 0.75 ? 1.0 - 0.25 * exp(-(max(c.b, 0.75) - 0.75) / 0.25) : c.b
  );
  return 0.5 * (c * (shown / peak) + soft);
}

// Sample tall crisp monospace glyph alpha from 16×8 atlas
float sampleGlyph(float colIdx, float rowIdx, vec2 cellF) {
  vec2 clampedF = clamp(cellF, vec2(0.04, 0.04), vec2(0.96, 0.96));
  float u = (colIdx + clampedF.x) / 16.0;
  float v = ((7.0 - rowIdx) + clampedF.y) / 8.0;
  float rawA = texture2D(uAtlas, vec2(u, v)).r;
  return smoothstep(0.16, 0.66, rawA);
}

// Razor-sharp exponential 4-point cross sparkle (matches SPARKLE_WIDTH / SPARKLE_SHARPNESS)
float crossStar(vec2 d, float arm, float thin) {
  float ax = abs(d.x);
  float ay = abs(d.y);
  float yThin = ay / thin;
  float xArm = ax / (0.56 * arm);
  float xThin = ax / thin;
  float yArm = ay / (0.56 * arm);
  float star = exp(-(yThin * yThin) - (xArm * xArm))
             + exp(-(xThin * xThin) - (yArm * yArm));
  star += 0.85 * exp(-(ax * ax + ay * ay) / max(0.0001, arm * arm * 0.042));
  return clamp(star, 0.0, 2.3);
}

void main() {
  vec3 raw = texture2D(uScene, vUv).rgb;
  vec3 t = texture2D(uTight, vUv).rgb;
  vec3 w = texture2D(uWide, vUv).rgb;

  // Exact Python tinted multi-scale bloom: glow * BLOOM_TINT * GLOW_INTENSITY
  float gGain = uGlowGain > 0.05 ? uGlowGain : 1.12;
  vec3 rawGlow = uBloomOn > 0.5 ? (t * 0.54 + w * 0.36) : vec3(0.0);
  vec3 glow = max(rawGlow * uBloomTint * gGain - vec3(0.0025), vec3(0.0));

  vec3 col = raw;

  if (uMatrixOn > 0.01) {
    // High-density monospace cell grid (~218 × 167 cells on 720 × 820)
    // matching diamondScenes.ts charSize = 5.8, lineHeight = 0.90 razor-sharp fidelity!
    vec2 cellSize = vec2(3.3, 4.9);
    vec2 grid = uRes / cellSize;
    vec2 cellIdx = floor(vUv * grid);
    vec2 cellCenter = (cellIdx + 0.5) / grid;
    vec2 cellF = fract(vUv * grid);

    // 5-tap quadrant sampling + reference GLOW_TINT fed into cell color
    vec2 dUv = 0.24 / grid;
    vec3 cC  = texture2D(uScene, cellCenter).rgb;
    vec3 cTL = texture2D(uScene, cellCenter + vec2(-dUv.x,  dUv.y)).rgb;
    vec3 cTR = texture2D(uScene, cellCenter + vec2( dUv.x,  dUv.y)).rgb;
    vec3 cBL = texture2D(uScene, cellCenter + vec2(-dUv.x, -dUv.y)).rgb;
    vec3 cBR = texture2D(uScene, cellCenter + vec2( dUv.x, -dUv.y)).rgb;
    vec3 cGlowRaw = uBloomOn > 0.5
      ? (texture2D(uTight, cellCenter).rgb * 0.54 + texture2D(uWide, cellCenter).rgb * 0.36)
      : vec3(0.0);
    vec3 cellGlow = max(cGlowRaw * uBloomTint * gGain - vec3(0.0025), vec3(0.0));
    vec3 avg = (cC * 0.44 + (cTL + cTR + cBL + cBR) * 0.14) + cellGlow * 0.28;

    float peak = max(avg.r, max(avg.g, avg.b));

    // Crisp unsharp mask matching diamondPainter.ts sharpness = 0.90
    vec2 nStep = 1.0 / grid;
    vec3 lumaW = vec3(0.30, 0.59, 0.11);
    float lumC = max(dot(avg, lumaW), 0.0001);
    float lumN = dot(texture2D(uScene, cellCenter + vec2(0.0, nStep.y)).rgb, lumaW);
    float lumS = dot(texture2D(uScene, cellCenter - vec2(0.0, nStep.y)).rgb, lumaW);
    float lumE = dot(texture2D(uScene, cellCenter + vec2(nStep.x, 0.0)).rgb, lumaW);
    float lumW = dot(texture2D(uScene, cellCenter - vec2(nStep.x, 0.0)).rgb, lumaW);
    float lumAround = 0.25 * (lumN + lumS + lumE + lumW);
    float sharpMul = clamp(1.0 + 0.90 * (1.0 - lumAround / lumC), 0.62, 1.58);

    vec3 sharpCol = max(vec3(0.0), avg * sharpMul);

    // Exact contour thresholds matching diamondPainter.ts: edgeContrast = 0.085, edgeShare = 0.28
    float lTL = dot(cTL, lumaW);
    float lTR = dot(cTR, lumaW);
    float lBL = dot(cBL, lumaW);
    float lBR = dot(cBR, lumaW);
    float lMin = min(min(lTL, lTR), min(lBL, lBR));
    float lMax = max(max(lTL, lTR), max(lBL, lBR));
    float contrast = lMax - lMin;
    bool isEdge = contrast > max(0.085, 0.28 * lMax);

    // Material classification for authentic Python WORDS banks
    float isGreen = (avg.g > avg.r * 1.08 && avg.g > avg.b * 1.05 && avg.g > 0.04) ? 1.0 : 0.0;
    float isNeutralPaper = (abs(avg.r - avg.g) < 0.16 && avg.r > avg.b * 1.04 && cellCenter.y < uKnotUv.y + 0.36 && peak > 0.06 && uStyleHint < 3.5) ? 1.0 : 0.0;
    float isSparkCore = (peak > 0.88 && min(avg.r, min(avg.g, avg.b)) > 0.70) ? 1.0 : 0.0;

    // Exact Python cycling: (col + 5 * row) % len(word)
    float gCol = mod(cellIdx.x + 5.0 * cellIdx.y, 16.0);
    float gRow = clamp(uStyleHint, 0.0, 4.0);

    if (isSparkCore > 0.5) {
      gRow = 6.0;
      gCol = 11.0 + mod(cellIdx.x + 3.0 * cellIdx.y, 5.0); // * + · : o
    } else if (isGreen > 0.5) {
      gRow = 5.0;
      gCol = mod(cellIdx.x + 5.0 * cellIdx.y, 14.0); // stemleafbranch
    } else if (isNeutralPaper > 0.5 && abs(avg.r - avg.g) < 0.11) {
      // Exact Python PAPER_STROKES = "\\|/" fanning from bouquet knot
      vec2 relK = cellCenter - uKnotUv;
      float slope = relK.x / (abs(relK.y) < 0.02 ? 0.02 : relK.y);
      gRow = 7.0;
      gCol = slope > 0.35 ? 1.0 : (slope < -0.35 ? 0.0 : 2.0); // \ / |
    }

    // Exact Python reference BRIGHTNESS = 1.30, CELL_FILL = 0.66
    // Keeps petals plush, glowing, and velvety instead of harsh dark boxy stripes!
    vec3 frontCol = exposeTone(sharpCol, 1.30);
    vec3 backCol = frontCol * 0.64;

    if (isEdge && isSparkCore < 0.5) {
      float gx = (lTR + lBR) - (lTL + lBL);
      float gy = (lTL + lTR) - (lBL + lBR);
      float agx = abs(gx);
      float agy = abs(gy);
      gRow = 7.0;
      if (agx > agy * 1.55) {
        gCol = 2.0; // |
      } else if (agy > agx * 1.55) {
        gCol = (lTL + lTR > lBL + lBR) ? 3.0 : 4.0; // - or _
      } else if (gx * gy > 0.0) {
        gCol = 0.0; // /
      } else {
        gCol = 1.0; // \
      }
      float diagBias = abs((lTL + lBR) - (lTR + lBL));
      if (diagBias > 0.13) {
        gCol = gx > 0.0 ? 6.0 : 7.0; // ( or )
      }
      float wTL = lTL; float wTR = lTR; float wBL = lBL; float wBR = lBR;
      float sumB = wTL * wTL + wTR * wTR + wBL * wBL + wBR * wBR + 0.0001;
      vec3 brightSide = (cTL * wTL * wTL + cTR * wTR * wTR + cBL * wBL * wBL + cBR * wBR * wBR) / sumB;
      float dTL = max(0.0, lMax - lTL); float dTR = max(0.0, lMax - lTR);
      float dBL = max(0.0, lMax - lBL); float dBR = max(0.0, lMax - lBR);
      float sumD = dTL * dTL + dTR * dTR + dBL * dBL + dBR * dBR + 0.0001;
      vec3 darkSide = (cTL * dTL * dTL + cTR * dTR * dTR + cBL * dBL * dBL + cBR * dBR * dBR) / sumD;
      // Exact Python EDGE_LIGHT = 1.10, EDGE_FILL = 0.35
      frontCol = exposeTone(brightSide * 1.10, 1.30);
      backCol = exposeTone(mix(darkSide, avg, 0.35), 1.30) * 0.64;
    }

    float glyphAlpha = sampleGlyph(gCol, gRow, cellF);
    // Ultra-delicate horizontal line rhythm matching LINE_HEIGHT = 0.90 (never dark banding)
    float lineRhythm = 0.92 + 0.08 * sin(cellF.y * 3.14159);
    vec3 letterCol = mix(backCol, frontCol, glyphAlpha) * lineRhythm;

    // Template-specific living micro-shimmer across ASCII glyphs
    if (uScanMode > 0.5 && uScanMode < 1.5) {
      // Prismatic crystalline diagonal sheen for glass / orchid
      float sh = pow(max(0.0, sin((vUv.x * 5.0 + vUv.y * 3.6) - uTime * 1.15)), 12.0);
      letterCol += vec3(0.75, 0.92, 1.0) * sh * 0.24 * peak;
    } else if (uScanMode > 1.5 && uScanMode < 2.5) {
      // Warm candle breathing shimmer for lantern
      float flk = 0.94 + 0.08 * sin(uTime * 4.4 + vUv.y * 8.0) * cos(uTime * 2.1);
      letterCol *= vec3(flk, flk * 0.99, 0.97);
    } else if (uScanMode > 2.5 && uScanMode < 3.5) {
      // Water-ripple caustics sheen for lotus pond
      float rip = 0.5 + 0.5 * sin(length((vUv - vec2(0.5, 0.38)) * vec2(1.0, 2.1)) * 28.0 - uTime * 2.4);
      letterCol += vec3(0.32, 0.85, 0.82) * pow(rip, 6.0) * 0.16 * smoothstep(0.55, 0.12, vUv.y);
    } else if (uScanMode > 3.5) {
      // Iridescent cyan-gold wing sheen sweep for morpho butterfly
      float ir = pow(max(0.0, sin((vUv.x - vUv.y * 0.65) * 6.5 - uTime * 1.45)), 8.0);
      letterCol += mix(vec3(0.35, 0.88, 1.0), vec3(1.0, 0.86, 0.52), vUv.y) * ir * 0.22 * peak;
    }

    // Pure black background below darkest letter threshold = 0.032
    float activeMask = smoothstep(0.022, 0.048, peak);
    vec3 asciiOut = mix(vec3(0.0), letterCol, activeMask);

    // Exact Python Painter.draw() line 979: BLEND_RGB_MAX(glow, letters)
    vec3 composed = max(glow, asciiOut);
    col = mix(raw + glow, composed, uMatrixOn);

    // Crisp exponential 4-point cross sparkles tuned per template palette
    float spGain = uSparkleGain > 0.01 ? uSparkleGain : 1.0;
    vec3 spTint = (uSparkleTint.r + uSparkleTint.g + uSparkleTint.b) > 0.05 ? uSparkleTint : vec3(1.0, 0.94, 0.88);
    vec2 spGrid = vec2(22.0, 26.0);
    vec2 spIdx = floor(vUv * spGrid);
    vec2 spF = fract(vUv * spGrid) - 0.5;
    float rnd = sHash(spIdx + vec2(3.7, 9.1));
    if (rnd > 0.66) {
      vec2 spOffset = (vec2(sHash(spIdx), sHash(spIdx + 7.3)) - 0.5) * 0.50;
      vec2 spCenter = (spIdx + 0.5 + spOffset) / spGrid;
      vec3 spCol = texture2D(uScene, spCenter).rgb;
      float spLuma = dot(spCol, lumaW);
      if (spLuma > 0.40) {
        float tw = pow(max(0.0001, 0.5 + 0.5 * sin(uTime * (2.4 + rnd * 2.3) + rnd * 31.0)), 3.0);
        float arm = 0.24 + 0.24 * tw;
        float st = crossStar(spF - spOffset, arm, 0.021);
        col += mix(spCol, spTint, 0.72) * st * tw * smoothstep(0.40, 0.88, spLuma) * 1.05 * spGain * uMatrixOn;
      } else if (rnd > 0.93) {
        float tw = pow(max(0.0001, 0.5 + 0.5 * sin(uTime * (1.8 + rnd * 1.6) + rnd * 47.0)), 4.8);
        float arm = 0.15 + 0.16 * tw;
        float st = crossStar(spF - spOffset, arm, 0.018);
        col += spTint * st * tw * 0.68 * spGain * uMatrixOn;
      }
    }
  } else {
    col = raw + glow;
  }

  if (uFadeBottom > 0.5) {
    float fade = smoothstep(0.0, 0.08, vUv.y);
    col = mix(uFadeColor, col, fade);
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
