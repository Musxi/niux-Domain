import terminalThemeSpec from '../../design/niux-terminal.theme.json';
import themeContract from '../../design/theme-contract.json';

export const THEME_SPEC_SCHEMA_VERSION = 1 as const;
export const THEME_SPEC_MAX_BYTES = 4096;

export type ThemeSpecMode = 'auto' | 'light' | 'dark';
export type TenantThemePreset = 'minimal-saas' | 'dark-terminal' | 'soft-glass' | 'enterprise-slate';
export type TenantThemeFont = 'system' | 'serif' | 'rounded' | 'mono';
export type TenantThemeDensity = 'compact' | 'comfortable';
export type TenantThemeShadow = 'none' | 'soft' | 'elevated';

export interface TenantThemeColorTokens {
  primary?: string | null;
  background?: string | null;
  surface?: string | null;
  foreground?: string | null;
  muted?: string | null;
  border?: string | null;
  ring?: string | null;
  danger?: string | null;
  success?: string | null;
  warning?: string | null;
}

export interface TenantThemeLayoutTokens {
  controlHeight?: string | null;
  fontSize?: string | null;
  spacing?: string | null;
  maxWidth?: string | null;
}

export interface TenantThemeTokens {
  schemaVersion?: typeof THEME_SPEC_SCHEMA_VERSION;
  mode?: ThemeSpecMode;
  preset?: TenantThemePreset;
  color?: TenantThemeColorTokens | null;
  colorDark?: TenantThemeColorTokens | null;
  radius?: string | null;
  font?: TenantThemeFont;
  density?: TenantThemeDensity;
  shadow?: TenantThemeShadow;
  layout?: TenantThemeLayoutTokens | null;
}

export interface ThemeSpecV1 extends TenantThemeTokens {
  schemaVersion: typeof THEME_SPEC_SCHEMA_VERSION;
}

export interface NormalizedTenantThemeTokens {
  schemaVersion?: typeof THEME_SPEC_SCHEMA_VERSION;
  mode: ThemeSpecMode | null;
  preset?: TenantThemePreset;
  color: Record<keyof TenantThemeColorTokens, string | null>;
  colorDark: Record<keyof TenantThemeColorTokens, string | null>;
  radius: string | null;
  font: TenantThemeFont | null;
  density: TenantThemeDensity | null;
  shadow: TenantThemeShadow | null;
  layout: Record<keyof TenantThemeLayoutTokens, string | null>;
}

export interface BrandingThemeInput {
  primaryColor?: string | null;
  borderRadius?: string | null;
  darkMode?: ThemeSpecMode | null;
  theme?: TenantThemeTokens | null;
}

export interface ResolveThemeTokensInput {
  branding?: BrandingThemeInput | null;
  appearance?: { variables?: Record<string, string | undefined> } | null;
  isDark?: boolean;
}

export interface ResolvedThemeTokens {
  preset: TenantThemePreset | 'custom';
  isDark: boolean;
  colors: Record<keyof TenantThemeColorTokens, string | null>;
  radius: string | null;
  font: TenantThemeFont;
  density: TenantThemeDensity;
  shadow: TenantThemeShadow;
  layout: Record<keyof TenantThemeLayoutTokens, string | null>;
}

export interface ResolvedTheme extends ResolvedThemeTokens {
  cssVariables: Record<string, string>;
  hasExplicitTheme: boolean;
}

const COLOR_KEYS: Array<keyof TenantThemeColorTokens> = [
  'primary', 'background', 'surface', 'foreground', 'muted', 'border', 'ring', 'danger', 'success', 'warning',
];
const LAYOUT_KEYS: Array<keyof TenantThemeLayoutTokens> = ['controlHeight', 'fontSize', 'spacing', 'maxWidth'];
const FONT_SET = new Set<string>(['system', 'serif', 'rounded', 'mono']);
const DENSITY_SET = new Set<string>(['compact', 'comfortable']);
const SHADOW_SET = new Set<string>(['none', 'soft', 'elevated']);
export const THEME_PRESET_NAMES = ['minimal-saas', 'dark-terminal', 'soft-glass', 'enterprise-slate'] as const;
const PRESET_SET = new Set<string>(THEME_PRESET_NAMES);
const MODE_SET = new Set<string>(['auto', 'light', 'dark']);
const STRICT_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_COLOR_RE =
  /^(?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\(\s*[0-9.%\s,/]+\)|hsla?\(\s*[0-9.a-zA-Z%\s,/]+\)|oklch\(\s*[0-9.%\s,/]+\))$/;
const SAFE_RADIUS_RE = /^(?:0|[0-9]+(?:\.[0-9]+)?(?:px|rem|em|%))$/;

const THEME_TOP_LEVEL_KEYS = new Set([
  'schemaVersion', 'mode', 'preset', 'color', 'colorDark', 'radius', 'font', 'density', 'shadow', 'layout',
]);

export const THEME_PRESETS: Record<TenantThemePreset, TenantThemeTokens> =
  themeContract.presets as Record<TenantThemePreset, TenantThemeTokens>;

export const DEFAULT_THEME_TOKENS: ResolvedThemeTokens =
  themeContract.defaultThemeTokens as unknown as ResolvedThemeTokens;

export const DEFAULT_DARK_THEME_COLORS: Record<keyof TenantThemeColorTokens, string> =
  themeContract.defaultDarkColors as Record<keyof TenantThemeColorTokens, string>;

/**
 * 终端主题（ThemeSpec v1）单一事实源：design/niux-terminal.theme.json。
 * 这是站点主题唯一含 hex 的文件；auth 的 branding.theme、feed 的 themeSpec、niux 站点默认主题共用同一份。
 */
export const TERMINAL_NIUX_THEME_SPEC = terminalThemeSpec as unknown as ThemeSpecV1;

export const DEFAULT_NIUX_THEME_SPEC: ThemeSpecV1 = TERMINAL_NIUX_THEME_SPEC;

const FONT_STACKS: Record<TenantThemeFont, string> = {
  system: '"Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  serif: 'Georgia, "Noto Serif SC", "Songti SC", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

const DENSITY_VARS: Record<TenantThemeDensity, Record<string, string>> = {
  compact: { '--band-control-height': '38px', '--band-control-sm-height': '30px', '--band-control-font-size': '0.8125rem' },
  comfortable: { '--band-control-height': '44px', '--band-control-sm-height': '34px', '--band-control-font-size': '0.875rem' },
};

const SHADOW_VARS: Record<TenantThemeShadow, Record<string, string>> = {
  none: { '--band-shadow-sm': 'none', '--band-shadow-md': 'none' },
  soft: { '--band-shadow-sm': '0 1px 2px rgba(15, 23, 42, 0.06)', '--band-shadow-md': '0 12px 32px rgba(15, 23, 42, 0.14)' },
  elevated: { '--band-shadow-sm': '0 2px 8px rgba(15, 23, 42, 0.10)', '--band-shadow-md': '0 24px 64px rgba(15, 23, 42, 0.22)' },
};

export function sanitizeThemeColor(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeThemeRadius(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SAFE_RADIUS_RE.test(trimmed) ? trimmed : null;
}

export const sanitizeThemeLength = sanitizeThemeRadius;

function isTenantThemePreset(value: unknown): value is TenantThemePreset {
  return typeof value === 'string' && PRESET_SET.has(value);
}

function normalizeMode(value: unknown): ThemeSpecMode | null {
  return typeof value === 'string' && MODE_SET.has(value) ? (value as ThemeSpecMode) : null;
}

function normalizeColorGroup(
  input: unknown,
  sanitize: (value?: string | null) => string | null,
): Record<keyof TenantThemeColorTokens, string | null> {
  const rawColor = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  return Object.fromEntries(
    COLOR_KEYS.map((key) => [key, sanitize(typeof rawColor[key] === 'string' ? rawColor[key] : null)]),
  ) as Record<keyof TenantThemeColorTokens, string | null>;
}

function normalizeLayoutGroup(input: unknown): Record<keyof TenantThemeLayoutTokens, string | null> {
  const rawLayout = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  return Object.fromEntries(
    LAYOUT_KEYS.map((key) => [key, sanitizeThemeLength(typeof rawLayout[key] === 'string' ? rawLayout[key] : null)]),
  ) as Record<keyof TenantThemeLayoutTokens, string | null>;
}

function stripEmptyColorGroup(group: Record<keyof TenantThemeColorTokens, string | null>): TenantThemeColorTokens | undefined {
  const out: TenantThemeColorTokens = {};
  for (const key of COLOR_KEYS) {
    const value = group[key];
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function stripEmptyLayout(group: Record<keyof TenantThemeLayoutTokens, string | null>): TenantThemeLayoutTokens | undefined {
  const out: TenantThemeLayoutTokens = {};
  for (const key of LAYOUT_KEYS) {
    const value = group[key];
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeThemeSpecTokens(raw: unknown): TenantThemeTokens | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return null;
  }
  if (new TextEncoder().encode(serialized).byteLength > THEME_SPEC_MAX_BYTES) return null;

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== THEME_SPEC_SCHEMA_VERSION) return null;
  const out: TenantThemeTokens = { schemaVersion: THEME_SPEC_SCHEMA_VERSION };
  const mode = normalizeMode(obj.mode);
  if (mode) out.mode = mode;
  if (isTenantThemePreset(obj.preset)) out.preset = obj.preset;
  for (const key of ['color', 'colorDark'] as const) {
    const group = stripEmptyColorGroup(
      normalizeColorGroup(obj[key], (value) =>
        typeof value === 'string' && STRICT_HEX_COLOR_RE.test(value.trim()) ? value.trim() : null,
      ),
    );
    if (group) out[key] = group;
  }
  if (obj.radius !== undefined) {
    const radius = sanitizeThemeRadius(typeof obj.radius === 'string' ? obj.radius : null);
    if (radius) out.radius = radius;
  }
  if (typeof obj.font === 'string' && FONT_SET.has(obj.font)) out.font = obj.font as TenantThemeFont;
  if (typeof obj.density === 'string' && DENSITY_SET.has(obj.density)) out.density = obj.density as TenantThemeDensity;
  if (typeof obj.shadow === 'string' && SHADOW_SET.has(obj.shadow)) out.shadow = obj.shadow as TenantThemeShadow;
  if (obj.layout !== undefined) {
    const layout = stripEmptyLayout(normalizeLayoutGroup(obj.layout));
    if (layout) out.layout = layout;
  }
  return out;
}

export function normalizeThemeSpecV1(raw: unknown): ThemeSpecV1 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if ((raw as Record<string, unknown>).schemaVersion !== THEME_SPEC_SCHEMA_VERSION) return null;
  const normalized = normalizeThemeSpecTokens(raw);
  return normalized && normalized.schemaVersion === 1 ? (normalized as ThemeSpecV1) : null;
}

export function normalizeTenantThemeTokens(raw: unknown): NormalizedTenantThemeTokens {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  return {
    schemaVersion: obj?.schemaVersion === THEME_SPEC_SCHEMA_VERSION ? THEME_SPEC_SCHEMA_VERSION : undefined,
    mode: normalizeMode(obj?.mode),
    preset: isTenantThemePreset(obj?.preset) ? obj.preset : undefined,
    color: normalizeColorGroup(obj?.color, sanitizeThemeColor),
    colorDark: normalizeColorGroup(obj?.colorDark, sanitizeThemeColor),
    radius: sanitizeThemeRadius(typeof obj?.radius === 'string' ? obj.radius : null),
    font: typeof obj?.font === 'string' && FONT_SET.has(obj.font) ? (obj.font as TenantThemeFont) : null,
    density: typeof obj?.density === 'string' && DENSITY_SET.has(obj.density) ? (obj.density as TenantThemeDensity) : null,
    shadow: typeof obj?.shadow === 'string' && SHADOW_SET.has(obj.shadow) ? (obj.shadow as TenantThemeShadow) : null,
    layout: normalizeLayoutGroup(obj?.layout),
  };
}

/** 读取旧配置时的兼容入口：接受旧颜色格式，丢弃已下线字段，并补齐 schemaVersion。 */
export function normalizeToThemeSpec(raw: unknown): ThemeSpecV1 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const normalized = normalizeTenantThemeTokens(raw);
  const color = stripEmptyColorGroup(normalized.color);
  const colorDark = stripEmptyColorGroup(normalized.colorDark);
  const layout = stripEmptyLayout(normalized.layout);
  const out: ThemeSpecV1 = { schemaVersion: 1 };
  if (normalized.mode) out.mode = normalized.mode;
  if (normalized.preset) out.preset = normalized.preset;
  if (color) out.color = color;
  if (colorDark) out.colorDark = colorDark;
  if (normalized.radius) out.radius = normalized.radius;
  if (normalized.font) out.font = normalized.font;
  if (normalized.density) out.density = normalized.density;
  if (normalized.shadow) out.shadow = normalized.shadow;
  if (layout) out.layout = layout;
  return Object.keys(out).length > 1 ? out : null;
}

function assertKnownKeys(obj: Record<string, unknown>, allowed: Set<string>, pathLabel: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) throw new Error(`${pathLabel} 包含不支持的字段：${key}`);
  }
}

function assertEnum(value: unknown, allowed: Set<string>, pathLabel: string): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'string' || !allowed.has(value)) throw new Error(`${pathLabel} 不是受支持的值`);
}

function assertColorGroupForWrite(input: unknown, pathLabel: string): void {
  if (input === undefined || input === null) return;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error(`${pathLabel} 必须是对象`);
  const obj = input as Record<string, unknown>;
  assertKnownKeys(obj, new Set(COLOR_KEYS), pathLabel);
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value !== 'string' || !STRICT_HEX_COLOR_RE.test(value.trim())) {
      throw new Error(`${pathLabel}.${key} 必须使用 #RRGGBB 颜色格式`);
    }
  }
}

function assertLengthGroupForWrite(input: unknown, pathLabel: string): void {
  if (input === undefined || input === null) return;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error(`${pathLabel} 必须是对象`);
  const obj = input as Record<string, unknown>;
  assertKnownKeys(obj, new Set(LAYOUT_KEYS), pathLabel);
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value !== 'string' || !sanitizeThemeLength(value)) {
      throw new Error(`${pathLabel}.${key} 必须使用 px/rem/em/% 长度格式`);
    }
  }
}

/**
 * 管理端写入严格校验：ThemeSpec v1、白名单字段、#RRGGBB、≤4KiB；
 * 任一未知字段或非法值直接抛错，避免静默丢弃管理员输入。
 */
export function validateThemeSpecForWrite(raw: unknown): ThemeSpecV1 {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('主题配置必须是 JSON 对象');
  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    throw new Error('主题配置不是可序列化的 JSON');
  }
  if (new TextEncoder().encode(serialized).byteLength > THEME_SPEC_MAX_BYTES) {
    throw new Error(`主题配置不能超过 ${THEME_SPEC_MAX_BYTES} 字节`);
  }
  const obj = raw as Record<string, unknown>;
  assertKnownKeys(obj, THEME_TOP_LEVEL_KEYS, 'theme');
  if (obj.schemaVersion !== THEME_SPEC_SCHEMA_VERSION) throw new Error('主题配置必须包含 schemaVersion: 1');
  assertEnum(obj.mode, MODE_SET, 'theme.mode');
  assertEnum(obj.preset, PRESET_SET, 'theme.preset');
  assertColorGroupForWrite(obj.color, 'theme.color');
  assertColorGroupForWrite(obj.colorDark, 'theme.colorDark');
  if (obj.radius !== undefined && obj.radius !== null) {
    if (typeof obj.radius !== 'string' || !sanitizeThemeRadius(obj.radius)) {
      throw new Error('theme.radius 必须使用 px/rem/em/% 或 0');
    }
  }
  assertEnum(obj.font, FONT_SET, 'theme.font');
  assertEnum(obj.density, DENSITY_SET, 'theme.density');
  assertEnum(obj.shadow, SHADOW_SET, 'theme.shadow');
  assertLengthGroupForWrite(obj.layout, 'theme.layout');
  const normalized = normalizeThemeSpecV1(obj);
  if (!normalized) throw new Error('主题配置校验失败');
  return normalized;
}

export function deriveThemeRadii(radius?: string | null): { panel: string; control: string; badge: string } {
  const clean = sanitizeThemeRadius(radius) ?? '8px';
  if (clean === '0') return { panel: '0', control: '0', badge: '0' };
  const match = /^([0-9]+(?:\.[0-9]+)?)(px|rem|em|%)$/.exec(clean);
  if (!match) {
    const fallback = deriveThemeRadii('8px');
    return { panel: '8px', control: fallback.control, badge: fallback.badge };
  }
  const value = Number(match[1]);
  const unit = match[2]!;
  const format = (n: number) => `${Math.round(n * 1000) / 1000}${unit}`;
  return {
    panel: clean,
    control: format(Math.max(0, value - 2)),
    badge: format(Math.max(0, value - 4)),
  };
}

function relativeLuminanceFromRgb(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const n = c / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const DARK_FOREGROUND_LUMINANCE = relativeLuminanceFromRgb(11, 17, 32);

function parseColorRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(trimmed);
  if (hex) {
    const raw = hex[1]!;
    if (raw.length === 3 || raw.length === 4) {
      return [
        Number.parseInt(raw[0]! + raw[0]!, 16),
        Number.parseInt(raw[1]! + raw[1]!, 16),
        Number.parseInt(raw[2]! + raw[2]!, 16),
      ];
    }
    return [
      Number.parseInt(raw.slice(0, 2), 16),
      Number.parseInt(raw.slice(2, 4), 16),
      Number.parseInt(raw.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*([0-9.]+)[\s,/]+([0-9.]+)[\s,/]+([0-9.]+)/i.exec(trimmed);
  if (!rgb) return null;
  const values = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 255)) return null;
  return [values[0]!, values[1]!, values[2]!];
}

function computeContrastRatio(foreground: string, background: string): number | null {
  const fg = parseColorRgb(foreground);
  const bg = parseColorRgb(background);
  if (!fg || !bg) return null;
  const l1 = relativeLuminanceFromRgb(fg[0], fg[1], fg[2]);
  const l2 = relativeLuminanceFromRgb(bg[0], bg[1], bg[2]);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function pickContrastForeground(hex: string): string {
  const rgb = parseColorRgb(hex);
  if (!rgb) return themeContract.contrastInk.onDark;
  const lum = relativeLuminanceFromRgb(rgb[0], rgb[1], rgb[2]);
  const contrastWithWhite = 1.05 / (lum + 0.05);
  const contrastWithDark = (lum + 0.05) / (DARK_FOREGROUND_LUMINANCE + 0.05);
  return contrastWithDark > contrastWithWhite ? themeContract.contrastInk.onLight : themeContract.contrastInk.onDark;
}

function resolveAdaptivePrimaryColor(color: string, isDark: boolean): string {
  if (!isDark) return color;
  const rgb = parseColorRgb(color);
  if (!rgb) return color;
  const lum = relativeLuminanceFromRgb(rgb[0], rgb[1], rgb[2]);
  if ((lum + 0.05) / (DARK_FOREGROUND_LUMINANCE + 0.05) >= 5.5) return color;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  for (let step = 1; step <= 20; step += 1) {
    const t = step / 20;
    const nr = rgb[0] + (255 - rgb[0]) * t;
    const ng = rgb[1] + (235 - rgb[1]) * t;
    const nb = rgb[2] + (195 - rgb[2]) * t;
    if ((relativeLuminanceFromRgb(nr, ng, nb) + 0.05) / (DARK_FOREGROUND_LUMINANCE + 0.05) >= 5.8) {
      return `#${clamp(nr)}${clamp(ng)}${clamp(nb)}`.toUpperCase();
    }
  }
  return color;
}

type ColorMap = Record<keyof TenantThemeColorTokens, string | null>;

function fillColorMap(group: ColorMap, base: Record<keyof TenantThemeColorTokens, string>): Record<keyof TenantThemeColorTokens, string> {
  return Object.fromEntries(COLOR_KEYS.map((key) => [key, group[key] ?? base[key]])) as Record<
    keyof TenantThemeColorTokens,
    string
  >;
}

function isColorGroupAccessible(colors: Record<keyof TenantThemeColorTokens, string>): boolean {
  const atLeast = (fg: string, bg: string, min: number) => {
    const ratio = computeContrastRatio(fg, bg);
    return ratio === null || ratio >= min;
  };
  return (
    atLeast(colors.foreground, colors.background, 4.5) &&
    atLeast(colors.foreground, colors.surface, 4.5) &&
    atLeast(colors.danger, colors.background, 3) &&
    atLeast(colors.success, colors.background, 3) &&
    atLeast(colors.warning, colors.background, 3)
  );
}

export function resolveThemeTokens(input: ResolveThemeTokensInput): ResolvedThemeTokens {
  const branding = input.branding ?? null;
  const rawTheme = branding?.theme ?? null;
  const theme = rawTheme ? normalizeTenantThemeTokens(rawTheme) : null;
  const vars = input.appearance?.variables ?? {};
  const mode = theme?.mode;
  const isDark =
    typeof input.isDark === 'boolean'
      ? input.isDark
      : mode === 'dark' || mode === 'light'
        ? mode === 'dark'
        : branding?.darkMode === 'dark';

  const presetName: TenantThemePreset | 'custom' = theme?.preset ?? 'custom';
  const presetTokens = presetName !== 'custom' ? THEME_PRESETS[presetName] : null;
  const presetNormalized = presetTokens ? normalizeTenantThemeTokens(presetTokens) : null;

  const hasAnyThemeField = Boolean(
    rawTheme ||
      branding?.primaryColor ||
      branding?.borderRadius ||
      vars.primaryColor ||
      vars.borderRadius ||
      vars.background ||
      vars.foreground ||
      vars.borderColor ||
      vars.mutedColor,
  );

  const explicitPrimary =
    sanitizeThemeColor(vars.primaryColor) ??
    (isDark ? theme?.colorDark.primary : null) ??
    theme?.color.primary ??
    sanitizeThemeColor(branding?.primaryColor) ??
    presetNormalized?.color.primary ??
    DEFAULT_THEME_TOKENS.colors.primary;

  const resolveColor = (key: keyof TenantThemeColorTokens, varKey?: string, legacyVarKey?: string): string | null => {
    if (varKey) {
      const v = sanitizeThemeColor(vars[varKey]);
      if (v) return v;
    }
    if (legacyVarKey) {
      const v = sanitizeThemeColor(vars[legacyVarKey]);
      if (v) return v;
    }
    const fromTheme = (isDark ? theme?.colorDark[key] : null) ?? theme?.color[key];
    if (fromTheme) return fromTheme;
    if (key === 'primary' || key === 'ring') return explicitPrimary ?? null;
    const fromPreset = presetNormalized?.color[key] ?? null;
    return fromPreset || null;
  };

  let colors: ColorMap = {
    primary: explicitPrimary ?? null,
    background: resolveColor('background', 'background', 'backgroundColor'),
    surface: resolveColor('surface', 'surface', 'cardColor'),
    foreground: resolveColor('foreground', 'foreground', 'foregroundColor'),
    muted: resolveColor('muted', 'mutedColor', 'mutedColor'),
    border: resolveColor('border', 'borderColor', 'borderColor'),
    ring: resolveColor('ring', 'ringColor', 'ringColor'),
    danger: resolveColor('danger', 'dangerColor', 'dangerColor'),
    success: resolveColor('success', 'successColor', 'successColor'),
    warning: resolveColor('warning', 'warningColor', 'warningColor'),
  };
  if (colors.primary && !colors.ring) colors.ring = colors.primary;

  const basePalette: Record<keyof TenantThemeColorTokens, string> = presetNormalized
    ? fillColorMap(presetNormalized.color, DEFAULT_THEME_TOKENS.colors as Record<keyof TenantThemeColorTokens, string>)
    : isDark
      ? DEFAULT_DARK_THEME_COLORS
      : (DEFAULT_THEME_TOKENS.colors as Record<keyof TenantThemeColorTokens, string>);
  const candidate = fillColorMap(colors, basePalette);
  if (!isColorGroupAccessible(candidate)) {
    colors = { ...basePalette };
  } else if (presetNormalized) {
    for (const key of COLOR_KEYS) {
      if (!colors[key] && basePalette[key]) colors[key] = basePalette[key];
    }
  }

  const radius =
    sanitizeThemeRadius(vars.borderRadius) ??
    theme?.radius ??
    sanitizeThemeRadius(branding?.borderRadius) ??
    presetNormalized?.radius ??
    DEFAULT_THEME_TOKENS.radius;

  return {
    preset: presetName,
    isDark,
    colors,
    radius,
    font: theme?.font ?? presetNormalized?.font ?? DEFAULT_THEME_TOKENS.font,
    density: theme?.density ?? presetNormalized?.density ?? DEFAULT_THEME_TOKENS.density,
    shadow: theme?.shadow ?? presetNormalized?.shadow ?? DEFAULT_THEME_TOKENS.shadow,
    layout: theme?.layout ?? { controlHeight: null, fontSize: null, spacing: null, maxWidth: null },
  };
}

function buildCssVariables(
  input: ResolveThemeTokensInput,
  forceExtendedTokens: boolean,
): { theme: ResolvedTheme; vars: Record<string, string> } {
  const resolved = resolveThemeTokens(input);
  const vars: Record<string, string> = {};
  const primaryRaw = resolved.colors.primary;
  const primary = primaryRaw ? resolveAdaptivePrimaryColor(primaryRaw, resolved.isDark) : null;
  const explicitFg = sanitizeThemeColor(input.appearance?.variables?.primaryForeground);

  if (primary) {
    vars['--idp-primary'] = primary;
    vars['--primary'] = primary;
    vars['--ring'] = primary;
    vars['--idp-ring'] = resolved.colors.ring ?? primary;
    const fg = explicitFg ?? pickContrastForeground(primary);
    vars['--idp-primary-foreground'] = fg;
    vars['--primary-foreground'] = fg;
  }

  const setColor = (key: keyof TenantThemeColorTokens, names: string[]) => {
    const value = sanitizeThemeColor(resolved.colors[key]);
    if (value) for (const name of names) vars[name] = value;
  };
  setColor('background', ['--idp-bg', '--background']);
  setColor('foreground', ['--idp-fg', '--foreground', '--card-foreground']);
  setColor('surface', ['--card', '--surface', '--surface-header']);
  setColor('border', ['--idp-border', '--border', '--input']);
  setColor('muted', ['--idp-muted', '--muted-foreground']);
  setColor('danger', ['--status-danger', '--danger']);
  setColor('success', ['--status-success', '--success']);
  setColor('warning', ['--status-warning', '--warning']);

  if (resolved.radius) {
    const radii = deriveThemeRadii(resolved.radius);
    vars['--idp-radius'] = radii.panel;
    vars['--radius'] = radii.panel;
    vars['--radius-sm'] = radii.badge;
    vars['--radius-md'] = radii.control;
    vars['--radius-lg'] = radii.panel;
  }

  if (input.branding?.theme || forceExtendedTokens) {
    const fontSans = FONT_STACKS[resolved.font];
    vars['--band-font-sans'] = fontSans;
    vars['--font-sans'] = fontSans;
    const fontMono = FONT_STACKS.mono;
    vars['--band-font-mono'] = fontMono;
    vars['--font-mono'] = fontMono;
    Object.assign(vars, DENSITY_VARS[resolved.density], SHADOW_VARS[resolved.shadow]);
    if (resolved.layout.controlHeight) vars['--band-control-height'] = resolved.layout.controlHeight;
    if (resolved.layout.fontSize) vars['--band-control-font-size'] = resolved.layout.fontSize;
    if (resolved.layout.spacing) vars['--band-spacing'] = resolved.layout.spacing;
    if (resolved.layout.maxWidth) vars['--band-auth-max-width'] = resolved.layout.maxWidth;
  }

  const hasExplicitTheme = Boolean(
    input.branding?.theme ||
      input.branding?.primaryColor ||
      input.branding?.borderRadius ||
      input.appearance?.variables?.primaryColor ||
      input.appearance?.variables?.borderRadius ||
      input.appearance?.variables?.background ||
      input.appearance?.variables?.foreground ||
      input.appearance?.variables?.borderColor ||
      input.appearance?.variables?.mutedColor,
  );
  const theme: ResolvedTheme = { ...resolved, cssVariables: vars, hasExplicitTheme };
  return { theme, vars };
}

function toRgbChannels(value: string | undefined): string | null {
  if (!value) return null;
  const rgb = parseColorRgb(value);
  return rgb ? `${rgb[0]} ${rgb[1]} ${rgb[2]}` : null;
}

function withHostAliases(vars: Record<string, string>, isDark: boolean): Record<string, string> {
  const out: Record<string, string> = { ...vars };
  const alias = (source: string | undefined, target: string) => {
    const channels = toRgbChannels(source);
    if (channels) out[target] = channels;
  };
  alias(vars['--primary'], '--color-primary');
  alias(vars['--background'], '--color-background');
  alias(vars['--card'], '--color-surface');
  alias(vars['--foreground'], '--color-text-main');
  alias(vars['--muted-foreground'], '--color-text-muted');
  alias(vars['--border'], '--color-border');
  alias(vars['--success'], '--color-success');
  alias(vars['--warning'], '--color-warning');
  alias(vars['--danger'], '--color-error');
  alias(vars['--primary'], '--color-info');
  alias(vars['--idp-ring'], '--color-ring');
  out['--grid-line'] = isDark ? themeContract.gridLines.dark : themeContract.gridLines.light;
  out['--dot-color'] = isDark ? themeContract.dotColors.dark : themeContract.dotColors.light;
  return out;
}

/** 仅返回显式主题产生的变量；用于把平台 branding 叠加到登录卡而不污染宿主全局。 */
export function resolveThemeCssVariables(input: ResolveThemeTokensInput): Record<string, string> {
  const { theme, vars } = buildCssVariables(input, false);
  if (!theme.hasExplicitTheme || !theme.colors.primary) return {};
  return withHostAliases(vars, theme.isDark);
}

export function resolveHostThemeCssVariables(branding: BrandingThemeInput | null | undefined, isDark: boolean): Record<string, string> {
  const { theme, vars } = buildCssVariables({ branding, isDark }, true);
  return withHostAliases(vars, theme.isDark);
}

function serializeCssVariables(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([key, value]) => `${key}:${value};`)
    .join('');
}

/** 为站点根节点生成 ThemeSpec 驱动的 CSS 变量；terminal 与深色组共用深色解析结果。 */
export function buildThemeCss(branding: BrandingThemeInput | null | undefined): string {
  const light = serializeCssVariables(resolveHostThemeCssVariables(branding, false));
  const dark = serializeCssVariables(resolveHostThemeCssVariables(branding, true));
  return [
    `html:root,html[data-theme="light"],html[data-theme="ocean"]{${light}}`,
    `html[data-theme="dark"],html[data-theme="midnight"],html[data-theme="forest"],html[data-theme="terminal"]{${dark}}`,
  ].join('');
}

export function resolveTheme(input: ResolveThemeTokensInput): ResolvedTheme {
  const { theme } = buildCssVariables(input, true);
  return theme;
}
