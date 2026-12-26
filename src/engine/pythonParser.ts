import type {
  AnimationConfig,
  CustomPythonPrimitive,
  ElementNode,
  ParseResult,
  TemplateId,
} from '../types/studio';
import { createConfigFromTemplate } from '../data/presets';
import { clamp, rgbToHex } from './math';
import { detectDiamondScriptKind, isDiamondArtPythonScript } from './diamondPainter';

function parseTupleColor(raw: string): string | null {
  const m = raw.match(/\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*\d{1,3})?\s*\)/);
  if (!m) return null;
  return rgbToHex({
    r: clamp(Number(m[1]), 0, 255),
    g: clamp(Number(m[2]), 0, 255),
    b: clamp(Number(m[3]), 0, 255),
  });
}

function isParticleButterflyScript(source: string): boolean {
  const lower = source.toLowerCase();
  const hasSpline = lower.includes('def spline') || lower.includes('spline(');
  const hasWing = lower.includes('def wing') || lower.includes('upper = wing') || lower.includes('upper=wing');
  const hasParticleAdd = lower.includes('np.add.at') || lower.includes('subprocess.popen');
  return (hasSpline && hasWing) || (hasWing && hasParticleAdd);
}

function detectTemplate(source: string): TemplateId {
  const diamondKind = detectDiamondScriptKind(source);
  if (diamondKind === 'peony') return 'peony-vase';
  if (diamondKind === 'rose') return 'rose';
  if (diamondKind === 'sakura') return 'sakura-branch';
  if (diamondKind === 'butterfly') return 'butterfly';
  if (isParticleButterflyScript(source)) return 'particle-butterfly';
  const lower = source.toLowerCase();
  const tplMatch = source.match(/TEMPLATE\s*=\s*["']([\w-]+)["']/);
  if (tplMatch) {
    const t = tplMatch[1].toLowerCase();
    if (
      [
        'particle-butterfly',
        'tulip',
        'rose',
        'sunflower',
        'orchid-vase',
        'lily-bouquet',
        'lavender-bouquet',
        'daisy-bouquet',
        'peony-vase',
        'sakura-branch',
        'lotus-pond',
        'nebula-rose',
        'heart',
        'lantern',
        'butterfly',
      ].includes(t)
    ) {
      return t as TemplateId;
    }
  }
  if (lower.includes('lavender')) return 'lavender-bouquet';
  if (lower.includes('daisy')) return 'daisy-bouquet';
  if (lower.includes('orchid')) return 'orchid-vase';
  if (lower.includes('lily')) return 'lily-bouquet';
  if (lower.includes('peony')) return 'peony-vase';
  if (lower.includes('sakura')) return 'sakura-branch';
  if (lower.includes('lotus')) return 'lotus-pond';
  if (lower.includes('glass_dome') || lower.includes('nebula_rose')) return 'nebula-rose';
  if (lower.includes('draw_rose') || lower.includes('rose bouquet')) return 'rose';
  if (lower.includes('draw_sunflower') || lower.includes('sunflower')) return 'sunflower';
  if (lower.includes('draw_heart') || lower.includes('heart_wreath')) return 'heart';
  if (lower.includes('draw_crescent') || lower.includes('lantern')) return 'lantern';
  if (lower.includes('draw_butterfl') || lower.includes('butterfly')) return 'butterfly';
  return 'tulip';
}

function extractCustomPrimitives(source: string): CustomPythonPrimitive[] {
  const prims: CustomPythonPrimitive[] = [];
  const ellipseRegex = /\.ellipse\s*\(\s*\(([^)]+)\)(?:[^)]*fill\s*=\s*(\([^)]+\)))?/g;
  let m: RegExpExecArray | null;
  while ((m = ellipseRegex.exec(source)) !== null) {
    const nums = m[1]
      .replace(/xy\(|sx\(|sy\(|ss\(|\)/g, '')
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !Number.isNaN(n));
    if (nums.length >= 4) {
      prims.push({
        kind: 'ellipse',
        coords: nums.slice(0, 4),
        fill: m[2] ? (parseTupleColor(m[2]) ?? undefined) : undefined,
      });
    }
    if (prims.length >= 80) break;
  }

  const lineRegex = /\.line\s*\(\s*\[([^\]]+)\](?:[^)]*fill\s*=\s*(\([^)]+\)))?/g;
  while ((m = lineRegex.exec(source)) !== null) {
    const nums = m[1]
      .replace(/xy\(|sx\(|sy\(|ss\(|\(|\)/g, '')
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !Number.isNaN(n));
    if (nums.length >= 4) {
      prims.push({
        kind: 'line',
        coords: nums,
        fill: m[2] ? (parseTupleColor(m[2]) ?? undefined) : undefined,
        width: 3,
      });
    }
    if (prims.length >= 120) break;
  }
  return prims;
}

export function parsePythonAnimationScript(
  source: string,
  baseConfig?: AnimationConfig
): ParseResult {
  const warnings: string[] = [];
  const detectedItems: string[] = [];

  if (!source || !source.trim()) {
    return {
      ok: false,
      summary: 'الكود فارغ. يرجى لصق كود Python أو رفع ملف .py.',
      warnings: ['لا يوجد محتوى للتحليل'],
      config: baseConfig ?? createConfigFromTemplate('particle-butterfly'),
      detectedItems: [],
    };
  }

  const template = detectTemplate(source);
  const config = createConfigFromTemplate(template);

  // Special high-fidelity parser for particle butterfly scripts (even single-line pasted!)
  if (template === 'particle-butterfly') {
    detectedItems.push('محرّك الجزيئات + Bloom (+35,000 جزيء)');

    const nameMatch = source.match(/NAME\s*=\s*["']([^"']*)["']/);
    if (nameMatch) {
      config.signature = nameMatch[1];
      detectedItems.push(`التوقيع: ${nameMatch[1]}`);
    }

    const tupleWH = source.match(/W\s*,\s*H\s*,\s*ART\s*,\s*FPS\s*,\s*SECONDS\s*=\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (tupleWH) {
      config.width = clamp(parseInt(tupleWH[1], 10), 320, 1920);
      config.height = clamp(parseInt(tupleWH[2], 10), 320, 1920);
      config.fps = clamp(parseInt(tupleWH[4], 10), 12, 60);
      config.duration = 15;
      detectedItems.push(`${config.width}×${config.height} · ${config.fps}fps · 15ث`);
    } else {
      const whMatch = source.match(/W\s*,\s*H\s*=\s*(\d+)\s*,\s*(\d+)/);
      if (whMatch) {
        config.width = clamp(parseInt(whMatch[1], 10), 320, 1920);
        config.height = clamp(parseInt(whMatch[2], 10), 320, 1920);
      }
      const fpsMatch = source.match(/FPS\s*=\s*(\d+)/);
      if (fpsMatch) config.fps = clamp(parseInt(fpsMatch[1], 10), 12, 60);
      config.duration = 15;
    }

    const seedMatch = source.match(/default_rng\(\s*(\d+)\s*\)|random\.seed\(\s*(\d+)\s*\)/);
    if (seedMatch) {
      config.seed = parseInt(seedMatch[1] || seedMatch[2], 10);
    }

    // Extract inner/outer RGB from `upper = wing(..., (r,g,b), (r,g,b))`
    const upperColors = source.match(/upper\s*=\s*wing\([\s\S]*?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)\s*,\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
    if (upperColors) {
      config.palette.primary = rgbToHex({
        r: Number(upperColors[1]),
        g: Number(upperColors[2]),
        b: Number(upperColors[3]),
      });
      config.palette.secondary = rgbToHex({
        r: Number(upperColors[4]),
        g: Number(upperColors[5]),
        b: Number(upperColors[6]),
      });
      config.palette.id = 'custom';
      config.palette.name = 'مستورد';
    }

    const bodyColMatch = source.match(/body_col\s*=\s*np\.full\([^,]+,\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+(?:\.\d+)?)\s*\)/);
    if (bodyColMatch) {
      config.palette.accent = rgbToHex({
        r: Number(bodyColMatch[1]),
        g: Number(bodyColMatch[2]),
        b: Number(bodyColMatch[3]),
      });
    }

    const bgMatch = source.match(/back\s*=\s*\(\s*np\.array\(\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)\s*\)/);
    if (bgMatch) {
      config.palette.bgBase = rgbToHex({
        r: Number(bgMatch[1]),
        g: Number(bgMatch[2]),
        b: Number(bgMatch[3]),
      });
    }

    const codeScrollMatch = source.match(/SHOW_CODE_SCROLL\s*=\s*(True|False)/);
    config.showCodeScroll = codeScrollMatch ? codeScrollMatch[1] === 'True' : true;

    const lineCount = source.split(/\r?\n/).length;
    if (lineCount <= 2) {
      warnings.push(
        'تم لصق الكود في سطر واحد (مضغوط). تم تشغيل المحرّك بنفس الجودة، وإعادة تنسيق ملف .py تلقائيًا عند التحميل.'
      );
    }

    return {
      ok: true,
      summary: `تمت القراءة بنجاح · ${detectedItems.join(' · ')}`,
      warnings,
      config,
      detectedItems,
    };
  }

  detectedItems.push(`النموذج: ${template}`);

  // Parse W, H, ART, FPS, SECONDS or W, H
  const fullTuple = source.match(
    /W\s*,\s*H\s*,\s*ART\s*,\s*FPS\s*,\s*SECONDS\s*=\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/
  );
  if (fullTuple) {
    config.width = clamp(parseInt(fullTuple[1], 10), 240, 1920);
    config.height = clamp(parseInt(fullTuple[2], 10), 240, 1920);
    config.fps = clamp(parseInt(fullTuple[4], 10), 12, 60);
    config.duration = 15;
    detectedItems.push(`${config.width}×${config.height} · ${config.fps}fps · 15ث`);
  } else {
    const whMatch = source.match(/W\s*,\s*H\s*=\s*(\d+)\s*,\s*(\d+)/);
    if (whMatch) {
      config.width = clamp(parseInt(whMatch[1], 10), 240, 1920);
      config.height = clamp(parseInt(whMatch[2], 10), 240, 1920);
      detectedItems.push(`المقاس: ${config.width}×${config.height}`);
    }

    // Parse FPS, DURATION (duration locked to 15s)
    const fpsDurMatch = source.match(/FPS\s*,\s*DURATION\s*=\s*(\d+)\s*,\s*(\d+(?:\.\d+)?)/);
    if (fpsDurMatch) {
      config.fps = clamp(parseInt(fpsDurMatch[1], 10), 12, 60);
      config.duration = 15;
      detectedItems.push(`${config.fps} FPS · 15ث`);
    } else {
      const fpsOnly = source.match(/^\s*FPS\s*=\s*(\d+)/m);
      if (fpsOnly) config.fps = clamp(parseInt(fpsOnly[1], 10), 12, 60);
      config.duration = 15;
    }
  }

  // Parse seed
  const seedMatch = source.match(/random\.seed\(\s*(\d+)\s*\)|default_rng\(\s*(\d+)\s*\)/);
  if (seedMatch) {
    config.seed = parseInt(seedMatch[1] || seedMatch[2], 10);
  }

  // Parse speed
  const speedMatch = source.match(/SPEED\s*=\s*(\d+(?:\.\d+)?)/);
  if (speedMatch) {
    config.speed = clamp(parseFloat(speedMatch[1]), 0.25, 3);
  }

  // Parse particle count
  const particleMatch = source.match(
    /(?:PARTICLE_COUNT\s*=\s*(\d+)|for\s+_\s+in\s+range\(\s*(\d+)\s*\)\s*:[\s\S]{0,60}PETALS)/
  );
  if (particleMatch) {
    const count = parseInt(particleMatch[1] || particleMatch[2], 10);
    if (!Number.isNaN(count)) {
      config.particleCount = clamp(count, 0, 200);
      detectedItems.push(`${config.particleCount} جزيء`);
    }
  }

  // Parse FLOWERS list
  const flowersMatch = source.match(/FLOWERS\s*=\s*\[([\s\S]*?)\]/);
  if (flowersMatch) {
    const tupleRegex = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d*(?:\.\d+)?)\s*\)/g;
    const parsedNodes: ElementNode[] = [];
    let tm: RegExpExecArray | null;
    while ((tm = tupleRegex.exec(flowersMatch[1])) !== null) {
      parsedNodes.push({
        x: parseFloat(tm[1]),
        y: parseFloat(tm[2]),
        size: clamp(parseFloat(tm[3]), 0.2, 2.5),
      });
    }
    if (parsedNodes.length > 0) {
      config.nodes = parsedNodes;
      detectedItems.push(`${parsedNodes.length} عنصر`);
    }
  }

  // Parse SIGNATURE / label / NAME
  const sigMatch =
    source.match(/SIGNATURE_LABEL\s*=\s*["']([^"']*)["']/) ??
    source.match(/^\s*label\s*=\s*["']([^"']*)["']/m) ??
    source.match(/NAME\s*=\s*["']([^"']*)["']/);
  if (sigMatch) {
    config.signature = sigMatch[1];
    if (sigMatch[1]) detectedItems.push(`التوقيع: ${sigMatch[1]}`);
  }

  // Parse TITLE_TEXT
  const titleMatch = source.match(/TITLE_TEXT\s*=\s*["']([^"']*)["']/);
  if (titleMatch) {
    config.titleText = titleMatch[1];
    if (titleMatch[1]) detectedItems.push(`العنوان: ${titleMatch[1]}`);
  }

  // Parse flags
  const raysMatch = source.match(/SHOW_RAYS\s*=\s*(True|False)/);
  if (raysMatch) config.showRays = raysMatch[1] === 'True';
  const glowMatch = source.match(/SHOW_GLOW\s*=\s*(True|False)/);
  if (glowMatch) config.showGlow = glowMatch[1] === 'True';
  const scrollMatch = source.match(/SHOW_CODE_SCROLL\s*=\s*(True|False)/);
  if (scrollMatch) config.showCodeScroll = scrollMatch[1] === 'True';

  // Parse color palette constants (supports both tuples and np.array((r,g,b)))
  const colorMap: Array<[RegExp, keyof AnimationConfig['palette']]> = [
    [/(?:PRIMARY_COLOR|PRIMARY)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'primary'],
    [/(?:SECONDARY_COLOR|SECONDARY)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'secondary'],
    [/(?:ACCENT_COLOR|ACCENT)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'accent'],
    [/(?:LEAF_COLOR|LEAF)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'leaf'],
    [/(?:WRAP_COLOR|WRAP)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'wrap'],
    [/(?:RIBBON_COLOR|RIBBON)\s*=\s*(?:np\.array\()?(\([^)]+\))/, 'ribbon'],
  ];
  let customColorsFound = 0;
  for (const [rx, key] of colorMap) {
    const cm = source.match(rx);
    if (cm) {
      const hex = parseTupleColor(cm[1]);
      if (hex) {
        config.palette[key] = hex;
        customColorsFound++;
      }
    }
  }

  if (customColorsFound === 0 && template === 'tulip' && source.includes('draw_tulip')) {
    const tulipFnMatch = source.match(/petals\s*=\s*\[([\s\S]*?)\]/);
    if (tulipFnMatch) {
      const cols = tulipFnMatch[1].match(
        /\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*\d{1,3})?\s*\)/g
      );
      if (cols && cols.length >= 2) {
        const c1 = parseTupleColor(cols[0]);
        const c2 = parseTupleColor(cols[1]);
        if (c1) config.palette.primary = c1;
        if (c2) config.palette.secondary = c2;
      }
    }
  }

  const knownStructured =
    isDiamondArtPythonScript(source) ||
    source.includes('FLOWERS') ||
    source.includes('draw_tulip') ||
    source.includes('draw_rose') ||
    source.includes('draw_sunflower') ||
    source.includes('draw_heart') ||
    source.includes('draw_crescent') ||
    source.includes('draw_butterfl');

  if (!knownStructured) {
    const prims = extractCustomPrimitives(source);
    if (prims.length > 0) {
      config.customMode = true;
      config.customPrimitives = prims;
      warnings.push(
        `لم يُطابق الكود أحد القوالب الجاهزة، فتم استخراج ${prims.length} شكل رسم من Pillow وعرضه مباشرة.`
      );
    } else {
      warnings.push(
        'هذا السكربت يستخدم منطق Python مخصّص خارج القوالب الجاهزة. لتشغيله بدقة 100% على جهازك استخدم Python + numpy + pillow + ffmpeg.'
      );
    }
  }

  return {
    ok: true,
    summary: `تمت القراءة بنجاح · ${detectedItems.join(' · ')}`,
    warnings,
    config,
    detectedItems,
  };
}
