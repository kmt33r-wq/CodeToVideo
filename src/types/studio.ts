export type TemplateId =
  | 'particle-butterfly'
  | 'tulip'
  | 'rose'
  | 'sunflower'
  | 'orchid-vase'
  | 'lily-bouquet'
  | 'lavender-bouquet'
  | 'daisy-bouquet'
  | 'peony-vase'
  | 'sakura-branch'
  | 'lotus-pond'
  | 'nebula-rose'
  | 'heart'
  | 'lantern'
  | 'butterfly'
  | 'snowy-pine'
  | 'crystal-snowflake'
  | 'rose-bouquet'
  | 'snowy-village'
  | 'rainy-boat'
  | 'rain-dance'
  | 'rain-embrace';

export type WorkspaceTab = 'editor' | 'templates' | 'code';

export interface ElementNode {
  x: number; // Normalized to 576 reference width
  y: number; // Normalized to 1024 reference height
  size: number;
  rotation?: number;
}

export interface PaletteConfig {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  leaf: string;
  wrap: string;
  ribbon: string;
  bgBase: string;
  bgGlow: string;
}

export interface CustomPythonPrimitive {
  kind: 'ellipse' | 'line' | 'polygon' | 'arc' | 'text';
  coords: number[];
  fill?: string;
  outline?: string;
  width?: number;
  startAngle?: number;
  endAngle?: number;
  text?: string;
}

export interface AnimationConfig {
  template: TemplateId;
  width: number;
  height: number;
  fps: number;
  duration: number;
  seed: number;
  speed: number;
  particleCount: number;
  showRays: boolean;
  showGlow: boolean;
  showCodeScroll?: boolean;
  signature: string;
  titleText: string;
  palette: PaletteConfig;
  nodes: ElementNode[];
  /** Optional custom script mode when user pastes/opens an arbitrary script */
  customMode?: boolean;
  customSourceLabel?: string;
  customPrimitives?: CustomPythonPrimitive[];
}

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  englishName: string;
  category: string;
  styleLabel?: string;
  description: string;
  defaultPaletteId: string;
  defaultSignature: string;
  defaultTitle: string;
  defaultNodes: ElementNode[];
  defaultParticleCount: number;
}

export interface ResolutionPreset {
  id: string;
  label: string;
  ratio: string;
  width: number;
  height: number;
}

export interface SavedPreset {
  id: string;
  name: string;
  createdAt: number;
  config: AnimationConfig;
}

export interface ParseResult {
  ok: boolean;
  summary: string;
  warnings: string[];
  config: AnimationConfig;
  detectedItems: string[];
}
