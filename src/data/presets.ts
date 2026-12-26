import type {
  AnimationConfig,
  ElementNode,
  PaletteConfig,
  ResolutionPreset,
  TemplateId,
  TemplateMeta,
} from '../types/studio';
import { createRng, randRange } from '../engine/math';

export const RESOLUTION_PRESETS: ResolutionPreset[] = [
  { id: 'reels', label: 'ريلز قياسي', ratio: '9:16', width: 576, height: 1024 },
  { id: 'reels-hd', label: 'ريلز عالي الدقة', ratio: '9:16', width: 720, height: 1280 },
  { id: 'square', label: 'منشور مربع', ratio: '1:1', width: 720, height: 720 },
  { id: 'landscape', label: 'أفقي عريض', ratio: '16:9', width: 1024, height: 576 },
];

export const PALETTES: PaletteConfig[] = [
  {
    id: 'electric-morpho',
    name: 'مورفو أزرق مضيء',
    primary: '#283cff',
    secondary: '#00dcff',
    accent: '#ffd68c',
    leaf: '#1e3a5f',
    wrap: '#1f294d',
    ribbon: '#38bdf8',
    bgBase: '#03040e',
    bgGlow: '#0d1442',
  },
  {
    id: 'blush-tulip',
    name: 'توليب وردي',
    primary: '#cb4d6c',
    secondary: '#f295a8',
    accent: '#ffd8a8',
    leaf: '#28643a',
    wrap: '#8f623c',
    ribbon: '#d46a82',
    bgBase: '#03040e',
    bgGlow: '#26111c',
  },
  {
    id: 'velvet-rose',
    name: 'جوري مخملي',
    primary: '#a81834',
    secondary: '#e84a68',
    accent: '#ffd0a0',
    leaf: '#225236',
    wrap: '#3d3028',
    ribbon: '#c89b6e',
    bgBase: '#03040e',
    bgGlow: '#290d16',
  },
  {
    id: 'golden-sun',
    name: 'شمس ذهبية',
    primary: '#d98814',
    secondary: '#f7c948',
    accent: '#fff0ad',
    leaf: '#2d6130',
    wrap: '#8a6242',
    ribbon: '#b88250',
    bgBase: '#03040e',
    bgGlow: '#261a0a',
  },
  {
    id: 'midnight-lantern',
    name: 'ليالي ذهبية',
    primary: '#d99a3a',
    secondary: '#f5ce7a',
    accent: '#fff3c4',
    leaf: '#233b5d',
    wrap: '#5b3b24',
    ribbon: '#c8963e',
    bgBase: '#03040e',
    bgGlow: '#17233f',
  },
  {
    id: 'amethyst-wing',
    name: 'فراشات البنفسج',
    primary: '#6f5ad6',
    secondary: '#b39cff',
    accent: '#ffd68c',
    leaf: '#234a4d',
    wrap: '#4a3d52',
    ribbon: '#9672d4',
    bgBase: '#03040e',
    bgGlow: '#1a1540',
  },
  {
    id: 'ivory-pearl',
    name: 'لؤلؤي هادئ',
    primary: '#c9b6a9',
    secondary: '#f2e9e1',
    accent: '#fff6e5',
    leaf: '#2d5940',
    wrap: '#756151',
    ribbon: '#c49d80',
    bgBase: '#03040e',
    bgGlow: '#1a181e',
  },
  {
    id: 'sakura-mist',
    name: 'ساكورا ناعمة',
    primary: '#d4688c',
    secondary: '#f7c3d4',
    accent: '#ffeef4',
    leaf: '#365942',
    wrap: '#a8b0c4',
    ribbon: '#6e58ad',
    bgBase: '#03040e',
    bgGlow: '#1e1c36',
  },
  {
    id: 'jade-lotus',
    name: 'لوتس وماء',
    primary: '#cc5c80',
    secondary: '#f5c2d4',
    accent: '#ffd87a',
    leaf: '#1f593f',
    wrap: '#1d4745',
    ribbon: '#d4a359',
    bgBase: '#03040e',
    bgGlow: '#0c242b',
  },
  {
    id: 'amber-dome',
    name: 'قبة الكهرمان',
    primary: '#b31b34',
    secondary: '#e8506c',
    accent: '#ffd27f',
    leaf: '#234d34',
    wrap: '#4a2e1f',
    ribbon: '#c99746',
    bgBase: '#03040e',
    bgGlow: '#26140f',
  },
  {
    id: 'orchid-glass',
    name: 'أوركيد أبيض وبنفسجي',
    primary: '#9142a0',
    secondary: '#f2e6f7',
    accent: '#f7d58b',
    leaf: '#28593e',
    wrap: '#8fb4cc',
    ribbon: '#c494d4',
    bgBase: '#03040e',
    bgGlow: '#181833',
  },
  {
    id: 'lavender-mist',
    name: 'خزامى بريفوينكل',
    primary: '#5d52c9',
    secondary: '#9ea5ff',
    accent: '#e2e6ff',
    leaf: '#3f6356',
    wrap: '#6e7ec4',
    ribbon: '#7c84eb',
    bgBase: '#03040e',
    bgGlow: '#161a42',
  },
  {
    id: 'peach-daisy',
    name: 'أقحوان وخوخي',
    primary: '#e08e1b',
    secondary: '#f2ede6',
    accent: '#fff9ef',
    leaf: '#346b2c',
    wrap: '#524438',
    ribbon: '#e8a878',
    bgBase: '#03040e',
    bgGlow: '#1e1912',
  },
  {
    id: 'stargazer-pink',
    name: 'زنبق ستارغيزر وردي',
    primary: '#bd1e5c',
    secondary: '#f77cae',
    accent: '#fff5f8',
    leaf: '#336630',
    wrap: '#422836',
    ribbon: '#d45a88',
    bgBase: '#03040e',
    bgGlow: '#240f1e',
  },
];

// Exact flower coordinates from the attached bouquet_animation.py
export const ATTACHED_TULIP_FLOWERS: ElementNode[] = [
  { x: 288, y: 330, size: 1.0 },
  { x: 235, y: 365, size: 0.91 },
  { x: 342, y: 360, size: 0.94 },
  { x: 190, y: 405, size: 0.82 },
  { x: 285, y: 405, size: 0.96 },
  { x: 385, y: 405, size: 0.82 },
  { x: 220, y: 455, size: 0.79 },
  { x: 285, y: 460, size: 0.88 },
  { x: 350, y: 455, size: 0.8 },
  { x: 250, y: 510, size: 0.72 },
  { x: 320, y: 510, size: 0.74 },
  { x: 165, y: 465, size: 0.67 },
  { x: 410, y: 465, size: 0.67 },
  { x: 205, y: 320, size: 0.66 },
  { x: 370, y: 320, size: 0.66 },
  { x: 260, y: 285, size: 0.65 },
  { x: 320, y: 285, size: 0.65 },
];

export const ROSE_BOUQUET_NODES: ElementNode[] = [
  { x: 288, y: 360, size: 1.08 },
  { x: 222, y: 392, size: 0.92 },
  { x: 354, y: 388, size: 0.95 },
  { x: 286, y: 448, size: 0.96 },
  { x: 175, y: 448, size: 0.78 },
  { x: 400, y: 446, size: 0.8 },
  { x: 230, y: 492, size: 0.76 },
  { x: 344, y: 492, size: 0.78 },
  { x: 252, y: 306, size: 0.78 },
  { x: 326, y: 306, size: 0.79 },
  { x: 196, y: 338, size: 0.66 },
  { x: 380, y: 338, size: 0.68 },
  { x: 288, y: 530, size: 0.72 },
];

export const SUNFLOWER_NODES: ElementNode[] = [
  { x: 288, y: 345, size: 1.12 },
  { x: 202, y: 425, size: 0.88 },
  { x: 376, y: 420, size: 0.9 },
  { x: 286, y: 472, size: 0.85 },
  { x: 176, y: 342, size: 0.64 },
  { x: 402, y: 340, size: 0.66 },
  { x: 234, y: 535, size: 0.68 },
  { x: 342, y: 535, size: 0.68 },
  { x: 288, y: 264, size: 0.62 },
];

function generateHeartNodes(): ElementNode[] {
  const nodes: ElementNode[] = [];
  const total = 22;
  for (let i = 0; i < total; i++) {
    const t = (i / total) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const scale = 11.2;
    nodes.push({
      x: Math.round(288 + x * scale),
      y: Math.round(470 + y * scale),
      size: i % 2 === 0 ? 0.82 : 0.64,
      rotation: t,
    });
  }
  return nodes;
}

export const HEART_NODES: ElementNode[] = generateHeartNodes();

export const LANTERN_NODES: ElementNode[] = [
  { x: 162, y: 520, size: 0.86 },
  { x: 288, y: 615, size: 1.12 },
  { x: 416, y: 505, size: 0.82 },
  { x: 222, y: 695, size: 0.64 },
  { x: 356, y: 685, size: 0.68 },
];

export const BUTTERFLY_NODES: ElementNode[] = [
  { x: 288, y: 390, size: 1.18, rotation: -0.18 },
  { x: 192, y: 495, size: 0.84, rotation: 0.25 },
  { x: 386, y: 472, size: 0.9, rotation: -0.28 },
  { x: 222, y: 300, size: 0.7, rotation: 0.14 },
  { x: 365, y: 318, size: 0.72, rotation: -0.2 },
  { x: 285, y: 580, size: 0.66, rotation: 0.12 },
  { x: 145, y: 610, size: 0.54, rotation: 0.3 },
  { x: 430, y: 605, size: 0.56, rotation: -0.3 },
  { x: 295, y: 225, size: 0.52, rotation: -0.1 },
];

export const TEMPLATES: TemplateMeta[] = [
  {
    id: 'particle-butterfly',
    name: 'فراشة الجزيئات المضيئة',
    englishName: 'Particle Morpho',
    category: 'طبيعة',
    styleLabel: 'WebGL 3D Shaders',
    description: 'أكثر من ٢٠٠٬٠٠٠ نقطة WebGL ثلاثية الأبعاد (1–2px) بأسطح بارامترية، عروق بارزة، اختبار عمق، تجمّع حلزوني 0–7ث، رفرفة وإضاءة Bloom انتقائية.',
    defaultPaletteId: 'electric-morpho',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: BUTTERFLY_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'tulip',
    name: 'باقة التوليب المضيئة',
    englishName: 'Tulip Bouquet',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: '١٢ زهرة توليب WebGL ثلاثية الأبعاد بعروق مضيئة وحواف كهربائية ونقاط ذهبية وتجمّع حلزوني 0–7ث مع إضاءة Bloom انتقائية.',
    defaultPaletteId: 'blush-tulip',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: ATTACHED_TULIP_FLOWERS,
    defaultParticleCount: 84,
  },
  {
    id: 'rose',
    name: 'ورود الحرير المضيئة',
    englishName: 'Luminous Swirl Roses',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'ثلاث ورود WebGL ثلاثية الأبعاد بعروق مضيئة وخيوط حريرية ونقاط ذهبية وتجمّع حلزوني 0–7ث مع إضاءة Bloom انتقائية.',
    defaultPaletteId: 'stargazer-pink',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: ROSE_BOUQUET_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'sunflower',
    name: 'باقة عباد الشمس',
    englishName: 'Golden Sunflower',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'زهور عباد شمس WebGL ثلاثية الأبعاد بعروق مضيئة وحواف ذهبية ونقاط متلألئة وتجمّع حلزوني 0–7ث مع إضاءة Bloom انتقائية.',
    defaultPaletteId: 'golden-sun',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: SUNFLOWER_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'orchid-vase',
    name: 'مزهرية الأوركيد والكريستال',
    englishName: 'Orchid Crystal Vase',
    category: 'فازات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'مزهرية أوركيد WebGL ثلاثية الأبعاد بزجاج مضيء وعروق متوهجة وحواف كهربائية ونقاط ذهبية وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'orchid-glass',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 248, y: 270, size: 0.94 },
      { x: 288, y: 225, size: 1.05 },
      { x: 332, y: 280, size: 0.96 },
      { x: 225, y: 342, size: 0.88 },
      { x: 356, y: 352, size: 0.86 },
      { x: 292, y: 315, size: 0.92 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'lily-bouquet',
    name: 'زنابق ستارغيزر الوردية',
    englishName: 'Stargazer Lilies',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'زنابق ستارغيزر WebGL ثلاثية الأبعاد ببتلات متقوسة وعروق مضيئة ونقاط ذهبية وتجمّع حلزوني 0–7ث مع إضاءة Bloom.',
    defaultPaletteId: 'stargazer-pink',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 288, y: 295, size: 1.08 },
      { x: 212, y: 360, size: 0.92 },
      { x: 364, y: 355, size: 0.94 },
      { x: 248, y: 445, size: 0.84 },
      { x: 332, y: 445, size: 0.86 },
      { x: 288, y: 392, size: 0.9 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'lavender-bouquet',
    name: 'باقة اللافندر والأورجانزا',
    englishName: 'Lavender Bouquet',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'مروحة لافندر WebGL ثلاثية الأبعاد بأورجانزا متلألئة وحواف كهربائية ونقاط ذهبية وتجمّع حلزوني 0–7ث مع إضاءة Bloom.',
    defaultPaletteId: 'lavender-mist',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 288, y: 290, size: 1.0 },
      { x: 215, y: 330, size: 0.88 },
      { x: 360, y: 330, size: 0.88 },
      { x: 255, y: 395, size: 0.82 },
      { x: 325, y: 395, size: 0.82 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'daisy-bouquet',
    name: 'باقة الأقحوان الأبيض',
    englishName: 'White Daisy Bouquet',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'باقة أقحوان WebGL ثلاثية الأبعاد بعروق مضيئة وحواف كهربائية ونقاط ذهبية وفيونكة ساتان وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'peach-daisy',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 288, y: 300, size: 1.04 },
      { x: 216, y: 342, size: 0.9 },
      { x: 356, y: 340, size: 0.92 },
      { x: 256, y: 416, size: 0.84 },
      { x: 328, y: 416, size: 0.86 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'peony-vase',
    name: 'فازة الفاوانيا المضيئة',
    englishName: 'Peony Ceramic Vase',
    category: 'فازات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'فازة فاوانيا WebGL ثلاثية الأبعاد بأزهار متعددة الطبقات وعروق مضيئة وحواف كهربائية ونقاط ذهبية وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'blush-tulip',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 288, y: 300, size: 1.15 },
      { x: 205, y: 355, size: 0.94 },
      { x: 372, y: 352, size: 0.96 },
      { x: 240, y: 255, size: 0.78 },
      { x: 342, y: 258, size: 0.8 },
      { x: 292, y: 392, size: 0.92 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'sakura-branch',
    name: 'باقة الساكورا والقمر',
    englishName: 'Moonlit Sakura Bouquet',
    category: 'باقات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'قبة أزهار ساكورا WebGL أمام بدر مضيء بحواف كهربائية وعروق متوهجة ونقاط ذهبية وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'sakura-mist',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 210, y: 265, size: 0.9 },
      { x: 270, y: 240, size: 1.0 },
      { x: 345, y: 215, size: 0.95 },
      { x: 405, y: 260, size: 0.86 },
      { x: 295, y: 325, size: 0.88 },
      { x: 370, y: 310, size: 0.82 },
      { x: 180, y: 340, size: 0.78 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'lotus-pond',
    name: 'زهرة اللوتس والماء',
    englishName: 'Lotus Water Pond',
    category: 'طبيعة',
    styleLabel: 'WebGL 3D Shaders',
    description: 'زهرة لوتس WebGL ثلاثية الأبعاد على تموّجات ماء مضيئة بحواف كهربائية ونقاط ذهبية وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'jade-lotus',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [
      { x: 288, y: 410, size: 1.18 },
      { x: 175, y: 505, size: 0.72 },
      { x: 405, y: 350, size: 0.68 },
    ],
    defaultParticleCount: 84,
  },
  {
    id: 'nebula-rose',
    name: 'وردة القبة الزجاجية',
    englishName: 'Glass Dome Rose',
    category: 'أشكال',
    styleLabel: 'WebGL 3D Shaders',
    description: 'وردة WebGL داخل قبة كريستال مضيئة بحواف كهربائية وعروق متوهجة ونقاط ذهبية وتجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'amber-dome',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 365, size: 1.25 }],
    defaultParticleCount: 84,
  },
  {
    id: 'heart',
    name: 'قلب من الزهور',
    englishName: 'Floral Heart',
    category: 'أشكال',
    styleLabel: 'WebGL 3D Shaders',
    description: 'قلب ورود WebGL ثلاثي الأبعاد بحواف كهربائية وعروق مضيئة ونقاط ذهبية وتجمّع حلزوني 0–7ث مع إضاءة Bloom.',
    defaultPaletteId: 'velvet-rose',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: HEART_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'lantern',
    name: 'هلال وفوانيس شرقية',
    englishName: 'Crescent & Lanterns',
    category: 'مناسبات',
    styleLabel: 'WebGL 3D Shaders',
    description: 'هلال وفوانيس WebGL ثلاثية الأبعاد بأسطح مضيئة وحواف كهربائية ونقاط ذهبية تتأرجح بهدوء بعد تجمّع حلزوني 0–7ث.',
    defaultPaletteId: 'midnight-lantern',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: LANTERN_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'butterfly',
    name: 'فراشات الحديقة الليلية',
    englishName: 'Moonlight Butterflies',
    category: 'طبيعة',
    styleLabel: 'WebGL 3D Shaders',
    description: 'سرب فراشات WebGL ثلاثية الأبعاد بأجنحة مورفو مضيئة وعروق بارزة وإطار داكن ونقاط ذهبية ترفرف بعد 0–7ث.',
    defaultPaletteId: 'amethyst-wing',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: BUTTERFLY_NODES,
    defaultParticleCount: 84,
  },
  {
    id: 'snowy-pine',
    name: 'شجرة الصنوبر الثلجية',
    englishName: 'Snowy Pine Tree',
    category: 'أشجار',
    styleLabel: 'Python · Pyodide',
    description: 'شجرة صنوبر شتوية بطبقات ثلجية متلألئة وأضواء دافئة وتساقط ثلج مستمر.',
    defaultPaletteId: 'electric-morpho',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 460, size: 1.0 }],
    defaultParticleCount: 92,
  },
  {
    id: 'crystal-snowflake',
    name: 'ندفة الثلج البلورية',
    englishName: 'Crystal Snowflake',
    category: 'تلج',
    styleLabel: 'Python · Pyodide',
    description: 'بلورة ثلج سداسية متماثلة بأذرع ريشية ولمعان جليدي ودوران هادئ.',
    defaultPaletteId: 'electric-morpho',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 480, size: 1.0 }],
    defaultParticleCount: 74,
  },
  {
    id: 'rose-bouquet',
    name: 'باقة الورد الملكية',
    englishName: 'Royal Rose Bouquet',
    category: 'باقات',
    styleLabel: 'Python · Pyodide',
    description: 'باقة من ١١ وردة مخملية ملفوفة بورق كريمي وفيونكة ساتان حمراء مع ذرات ذهب وبتلات متساقطة.',
    defaultPaletteId: 'velvet-rose',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 420, size: 1.0 }],
    defaultParticleCount: 76,
  },
  {
    id: 'snowy-village',
    name: 'القرية الثلجية',
    englishName: 'Snowy Alpine Village',
    category: 'قرى',
    styleLabel: 'Python · Pyodide',
    description: 'أكواخ خشبية دافئة وسط جبال الثلج تحت شفق قطبي وهلال مضيء ودخان مدافئ وتساقط ثلج مستمر.',
    defaultPaletteId: 'electric-morpho',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 480, size: 1.0 }],
    defaultParticleCount: 104,
  },
  {
    id: 'rainy-boat',
    name: 'قارب في بحر وأمطار',
    englishName: 'Rainy Sea Boat',
    category: 'مطر',
    styleLabel: 'Python · Pyodide',
    description: 'قارب شراعي خشبي بفانوس ذهبي متأرجح فوق أمواج الليل تحت أمطار مائلة وتموّجات ماء متسعة.',
    defaultPaletteId: 'electric-morpho',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 460, size: 1.0 }],
    defaultParticleCount: 112,
  },
  {
    id: 'rain-dance',
    name: 'رقصة تحت المطر',
    englishName: 'Dance in the Rain',
    category: 'رومانسي',
    styleLabel: 'Python · Pyodide',
    description: 'ثنائي يرقص بانسيابية تحت إنارة عمود شارع دافئ في المطر مع فستان متمايل وانعكاس على الأرض المبللة.',
    defaultPaletteId: 'midnight-lantern',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 480, size: 1.0 }],
    defaultParticleCount: 120,
  },
  {
    id: 'rain-embrace',
    name: 'عناق تحت المطر',
    englishName: 'Embrace in the Rain',
    category: 'رومانسي',
    styleLabel: 'Python · Pyodide',
    description: 'ثنائي يتعانق بدفء تحت مظلة شفافة مضيئة وسط المطر مع قطرات متساقطة من حوافها وأضواء بوكيه ليلية.',
    defaultPaletteId: 'amethyst-wing',
    defaultSignature: 'ahm3d.dev',
    defaultTitle: '',
    defaultNodes: [{ x: 288, y: 480, size: 1.0 }],
    defaultParticleCount: 128,
  },
];

export function getTemplateById(id: TemplateId): TemplateMeta {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
}

export function getPaletteById(id: string): PaletteConfig {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

export function createConfigFromTemplate(
  id: TemplateId,
  overrides?: Partial<AnimationConfig>
): AnimationConfig {
  const meta = getTemplateById(id);
  const palette = getPaletteById(meta.defaultPaletteId);
  return {
    template: meta.id,
    width: 720,
    height: 1280,
    fps: 30,
    seed: meta.id === 'particle-butterfly' ? 7 : 17,
    speed: 1,
    particleCount: meta.defaultParticleCount,
    showRays: true,
    showGlow: true,
    showCodeScroll: true,
    signature: meta.defaultSignature,
    titleText: meta.defaultTitle,
    palette: { ...palette },
    nodes: meta.defaultNodes.map((n) => ({ ...n })),
    customMode: false,
    ...overrides,
    duration: 15,
  };
}

export function randomizeLayoutNodes(template: TemplateId, seed: number): ElementNode[] {
  const rng = createRng(seed);
  if (template === 'heart') {
    const nodes: ElementNode[] = [];
    const total = Math.floor(randRange(rng, 20, 26));
    const scale = randRange(rng, 10.4, 12.2);
    const cy = randRange(rng, 455, 485);
    for (let i = 0; i < total; i++) {
      const t = (i / total) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      nodes.push({
        x: Math.round(288 + x * scale + randRange(rng, -6, 6)),
        y: Math.round(cy + y * scale + randRange(rng, -6, 6)),
        size: Number(randRange(rng, 0.58, 0.9).toFixed(2)),
        rotation: t,
      });
    }
    return nodes;
  }

  if (template === 'lantern') {
    const count = 5;
    const xs = [148, 222, 288, 358, 428];
    return xs.slice(0, count).map((x, idx) => ({
      x: Math.round(x + randRange(rng, -16, 16)),
      y: Math.round(idx === 2 ? randRange(rng, 580, 640) : randRange(rng, 480, 700)),
      size: Number((idx === 2 ? randRange(rng, 1.0, 1.2) : randRange(rng, 0.62, 0.9)).toFixed(2)),
    }));
  }

  if (template === 'butterfly') {
    const count = Math.floor(randRange(rng, 8, 12));
    return Array.from({ length: count }, (_, i) => ({
      x: Math.round(i === 0 ? 288 + randRange(rng, -25, 25) : randRange(rng, 120, 460)),
      y: Math.round(i === 0 ? 390 + randRange(rng, -35, 35) : randRange(rng, 210, 680)),
      size: Number((i === 0 ? randRange(rng, 1.05, 1.28) : randRange(rng, 0.48, 0.9)).toFixed(2)),
      rotation: Number(randRange(rng, -0.35, 0.35).toFixed(2)),
    }));
  }

  const base = getTemplateById(template).defaultNodes;
  return base.map((n) => ({
    x: Math.round(n.x + randRange(rng, -18, 18)),
    y: Math.round(n.y + randRange(rng, -18, 18)),
    size: Number(Math.max(0.45, Math.min(1.25, n.size + randRange(rng, -0.1, 0.1))).toFixed(2)),
  }));
}

/**
 * Exact copy of the user's attached script so users can load it in one click
 * from the Import dialog or compare side by side.
 */
export const ATTACHED_SAMPLE_PYTHON = `"""
Bouquet animation - inspired by the supplied reference video.
Output: bouquet_animation.mp4
Install:
    pip install pillow numpy imageio imageio-ffmpeg
Run:
    python bouquet_animation.py
"""

import math
import random
import numpy as np
import imageio.v2 as imageio
from PIL import Image, ImageDraw, ImageFilter

W, H = 576, 1024
FPS, DURATION = 30, 15
FRAMES = FPS * DURATION
SCALE = 2                       # supersampling for smoother edges
OUT = "bouquet_animation.mp4"

random.seed(17)

# Flower-head layout: (x, y, size). Coordinates are relative to the canvas.
FLOWERS = [
    (288, 330, 1.00), (235, 365, .91), (342, 360, .94),
    (190, 405, .82), (285, 405, .96), (385, 405, .82),
    (220, 455, .79), (285, 460, .88), (350, 455, .80),
    (250, 510, .72), (320, 510, .74),
    (165, 465, .67), (410, 465, .67),
    (205, 320, .66), (370, 320, .66),
    (260, 285, .65), (320, 285, .65),
]

def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)

def xy(v):
    return int(v * SCALE)

def make_background():
    y, x = np.mgrid[0:H*SCALE, 0:W*SCALE]
    cx, cy = W*SCALE * .50, H*SCALE * .42
    r = np.sqrt(((x-cx)/(W*SCALE*.64))**2 + ((y-cy)/(H*SCALE*.50))**2)
    glow = np.clip(1-r, 0, 1)**2
    arr = np.zeros((H*SCALE, W*SCALE, 3), dtype=np.uint8)
    arr[:, :, 0] = (5 + glow*19).astype(np.uint8)
    arr[:, :, 1] = (4 + glow*10).astype(np.uint8)
    arr[:, :, 2] = (6 + glow*8).astype(np.uint8)
    return Image.fromarray(arr, "RGB")

BACKGROUND = make_background()

def polygon(draw, pts, fill, outline=None, width=1):
    pts = [(xy(x), xy(y)) for x, y in pts]
    draw.polygon(pts, fill=fill)
    if outline:
        draw.line(pts + [pts[0]], fill=outline, width=xy(width), joint="curve")

def draw_leaf(draw, x1, y1, x2, y2, width, color=(36, 91, 54)):
    dx, dy = x2-x1, y2-y1
    length = max(1, math.hypot(dx, dy))
    nx, ny = -dy/length, dx/length
    pts = [
        (x1, y1),
        (x1+dx*.28+nx*width, y1+dy*.28+ny*width),
        (x1+dx*.72+nx*width*.55, y1+dy*.72+ny*width*.55),
        (x2, y2),
        (x1+dx*.62-nx*width*.6, y1+dy*.62-ny*width*.6),
        (x1+dx*.25-nx*width, y1+dy*.25-ny*width),
    ]
    polygon(draw, pts, color, (19, 57, 36), 1)
    draw.line([(xy(x1),xy(y1)), (xy(x2),xy(y2))],
              fill=(82, 126, 71), width=xy(1))

def draw_stem_and_leaves(draw, x, y, scale, reveal):
    base_y = 720
    tip_y = y + 38*scale
    end_y = base_y - (base_y-tip_y)*reveal
    draw.line([(xy(x),xy(base_y)), (xy(x-5*scale),xy(end_y))],
              fill=(39, 100, 58), width=xy(5*scale))
    leaf_specs = [
        (x-2, 665, x-75*scale, 570, 22*scale),
        (x-2, 625, x+70*scale, 535, 19*scale),
        (x-3, 685, x+48*scale, 615, 15*scale),
    ]
    for lx, ly, ex, ey, wid in leaf_specs:
        if reveal > .38:
            local = ease((reveal-.38)/.48)
            ex2 = lx + (ex-lx)*local
            ey2 = ly + (ey-ly)*local
            draw_leaf(draw, lx, ly, ex2, ey2, wid*local)

def draw_tulip(im, cx, cy, size, reveal, seed):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    s = size * reveal
    d.line([(xy(cx),xy(720)), (xy(cx-3*s),xy(cy+28*s))],
           fill=(48, 111, 62, 255), width=xy(max(2,4*s)))
    bbox = [cx-29*s, cy-25*s, cx+29*s, cy+34*s]
    d.ellipse(tuple(xy(v) for v in bbox), fill=(132, 48, 67, 255))
    petals = [
        (cx-23*s, cy-23*s, cx+2*s, cy+31*s, (203, 91, 117,255)),
        (cx-8*s, cy-32*s, cx+19*s, cy+30*s, (236, 143, 160,255)),
        (cx+3*s, cy-24*s, cx+29*s, cy+31*s, (190, 72, 99,255)),
        (cx-14*s, cy-16*s, cx+14*s, cy+32*s, (225, 119, 142,255)),
    ]
    for box in petals:
        coords = tuple(xy(v) for v in box[:4])
        d.ellipse(coords, fill=box[4])
    d.ellipse((xy(cx-9*s),xy(cy-22*s),xy(cx-1*s),xy(cy+12*s)),
              fill=(255, 190, 196, 115))
    d.arc((xy(cx-23*s),xy(cy-26*s),xy(cx+24*s),xy(cy+31*s)),
          195, 330, fill=(255, 184, 193, 170), width=xy(max(1,s*2)))
    layer = layer.filter(ImageFilter.GaussianBlur(xy(.35)))
    im.alpha_composite(layer)

def draw_wrapping(im, reveal):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    t = ease(reveal)
    left = [(286,690),(142,565),(165,735),(244,855),(286,880)]
    right = [(290,690),(434,565),(411,735),(332,855),(290,880)]
    def lerp_pts(points):
        return [(286+(x-286)*t, 690+(y-690)*t) for x,y in points]
    polygon(d, lerp_pts(left), (139,91,55,245), (191,139,91,255), 3)
    polygon(d, lerp_pts(right), (165,111,69,245), (211,158,105,255), 3)
    d.line([(xy(286),xy(704)),(xy(220),xy(823)),(xy(266),xy(866))],
           fill=(218,170,116,190), width=xy(3))
    d.line([(xy(291),xy(704)),(xy(355),xy(823)),(xy(310),xy(866))],
           fill=(94,59,39,190), width=xy(3))
    polygon(d, [(247,820),(329,820),(311,930),(265,930)],
            (125,78,48,255), (191,133,84,255), 2)
    im.alpha_composite(layer)

def draw_bow(im, reveal):
    if reveal <= 0:
        return
    layer = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(layer)
    d.ellipse((xy(205),xy(820),xy(282),xy(868)), fill=(174,73,98,255),
              outline=(241,158,174,255), width=xy(3))
    d.ellipse((xy(294),xy(820),xy(371),xy(868)), fill=(195,91,116,255),
              outline=(247,174,185,255), width=xy(3))
    polygon(d, [(278,840),(240,915),(263,922),(294,851)],
            (207,105,128,255), (244,164,178,255), 2)
    polygon(d, [(298,842),(340,915),(317,924),(285,851)],
            (181,75,102,255), (241,157,176,255), 2)
    d.ellipse((xy(267),xy(826),xy(310),xy(866)), fill=(226,129,151,255),
              outline=(255,190,201,255), width=xy(3))
    d.ellipse((xy(279),xy(835),xy(298),xy(856)), fill=(157,59,85,255))
    d.arc((xy(211),xy(824),xy(277),xy(862)), 190, 300,
          fill=(255,196,205,230), width=xy(3))
    d.arc((xy(300),xy(824),xy(365),xy(862)), 220, 345,
          fill=(255,196,205,230), width=xy(3))
    im.alpha_composite(layer)

PETALS = []
for _ in range(72):
    PETALS.append({
        "x": random.uniform(20, W-20),
        "y": random.uniform(-H, H),
        "speed": random.uniform(35, 105),
        "drift": random.uniform(-22, 22),
        "size": random.uniform(2.2, 5.5),
        "phase": random.uniform(0, math.tau),
        "pink": random.choice([(238,139,157),(201,91,117),(255,181,190)])
    })

def draw_petals(im, seconds, alpha=1.0):
    d = ImageDraw.Draw(im, "RGBA")
    for p in PETALS:
        y = (p["y"] + seconds*p["speed"]) % (H+100) - 50
        x = p["x"] + math.sin(seconds*1.8+p["phase"])*p["drift"]
        rot = seconds*2.3+p["phase"]
        r = p["size"]
        pts = []
        for k in range(8):
            a = rot + k*math.tau/8
            rr = r*(1 if k%2==0 else .55)
            pts.append((xy(x+math.cos(a)*rr*1.7), xy(y+math.sin(a)*rr)))
        col = (*p["pink"], int(190*alpha))
        d.polygon(pts, fill=col)
        d.ellipse((xy(x-r*.55),xy(y-r*.3),xy(x+r*.55),xy(y+r*.3)),
                  fill=(255,205,210,int(80*alpha)))

def add_light_rays(im, seconds):
    overlay = Image.new("RGBA", im.size, (0,0,0,0))
    d = ImageDraw.Draw(overlay)
    for i in range(5):
        x = 80 + i*105 + math.sin(seconds*.25+i)*10
        d.polygon([(xy(x),0),(xy(x+10),0),(xy(x+220),xy(760)),
                   (xy(x+180),xy(760))], fill=(255,183,127,7))
    overlay = overlay.filter(ImageFilter.GaussianBlur(xy(22)))
    im.alpha_composite(overlay)

def render_frame(frame):
    sec = frame / FPS
    im = BACKGROUND.convert("RGBA").copy()
    add_light_rays(im, sec)
    draw_petals(im, sec, .60)
    stem_reveal = ease(sec / 3.0)
    for i, (x,y,size) in enumerate(FLOWERS):
        spread_x = x + (x-288)*.08
        draw_stem_and_leaves(ImageDraw.Draw(im), spread_x, y, size, stem_reveal)
    for i, (x,y,size) in enumerate(FLOWERS):
        start = 1.0 + i*.105
        r = ease((sec-start)/.65)
        if r > 0:
            draw_tulip(im, x, y, size, r, i)
    paper = ease((sec-2.1)/1.35)
    draw_wrapping(im, paper)
    bow = ease((sec-3.0)/1.0)
    draw_bow(im, bow)
    draw_petals(im, sec+1.7, .92)
    if sec > 4:
        glow = Image.new("RGBA", im.size, (0,0,0,0))
        gd = ImageDraw.Draw(glow)
        pulse = (math.sin(sec*1.2)+1)/2
        gd.ellipse((xy(115),xy(225),xy(460),xy(900)),
                   outline=(255,188,151,int(9+8*pulse)), width=xy(10))
        glow = glow.filter(ImageFilter.GaussianBlur(xy(20)))
        im.alpha_composite(glow)
    im = im.convert("RGB").resize((W,H), Image.Resampling.LANCZOS)
    signature = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(signature)
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("DejaVuSans.ttf", 20)
    except Exception:
        font = ImageFont.load_default()
    label = "ahm3d.dev"
    bbox = sd.textbbox((0, 0), label, font=font, stroke_width=1)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (W - tw) // 2
    ty = 972
    sd.text((tx, ty), label, font=font, fill=(245, 220, 210, 185),
            stroke_width=1, stroke_fill=(20, 10, 10, 150))
    im = Image.alpha_composite(im.convert("RGBA"), signature).convert("RGB")
    return np.asarray(im)

def main():
    print(f"Rendering {FRAMES} frames at {FPS} FPS...")
    writer = imageio.get_writer(
        OUT, fps=FPS, codec="libx264", quality=8,
        macro_block_size=1, pixelformat="yuv420p"
    )
    try:
        for frame in range(FRAMES):
            writer.append_data(render_frame(frame))
            if frame % 30 == 0:
                print(f"{frame}/{FRAMES}")
    finally:
        writer.close()
    print(f"Done: {OUT}")

if __name__ == "__main__":
    main()
`;
