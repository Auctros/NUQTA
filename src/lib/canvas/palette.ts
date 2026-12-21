/**
 * NUQTA Canvas — palette resolution for rendering / export.
 * Model records only store palette NAMES; actual colours are resolved here for
 * the active theme (or the fixed light palette used by exported files).
 */
import {
  CANVAS_PALETTE_VALUES,
  CANVAS_PALETTE_VALUES_DARK,
  type CanvasColor
} from './model';

export type CanvasThemeMode = 'light' | 'dark';

export function canvasPalette(theme: CanvasThemeMode = 'light'): Record<CanvasColor, string> {
  return theme === 'dark' ? CANVAS_PALETTE_VALUES_DARK : CANVAS_PALETTE_VALUES;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = hex.trim().replace('#', '');
  if (normalized.length === 3) {
    const r = parseInt(normalized[0] + normalized[0], 16);
    const g = parseInt(normalized[1] + normalized[1], 16);
    const b = parseInt(normalized[2] + normalized[2], 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return { r, g, b };
  }
  if (normalized.length !== 6) return null;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return null;
  return { r, g, b };
}

export function withAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, alpha))})`;
}

/** Mix colour `a` with colour `b`; `amountB` = 0 returns a, 1 returns b. */
export function mixHex(a: string, b: string, amountB: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  if (!ca || !cb) return a;
  const t = Math.max(0, Math.min(1, amountB));
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(ca.r + (cb.r - ca.r) * t)}${toHex(ca.g + (cb.g - ca.g) * t)}${toHex(ca.b + (cb.b - ca.b) * t)}`;
}

export function shapeFillColor(color: CanvasColor, theme: CanvasThemeMode): string {
  return withAlpha(canvasPalette(theme)[color], theme === 'dark' ? 0.22 : 0.16);
}

export function stickyBackgroundColor(color: CanvasColor, theme: CanvasThemeMode): string {
  const p = canvasPalette(theme)[color];
  if (theme === 'light') return mixHex(p, '#ffffff', 0.72);
  return withAlpha(p, 0.28);
}

export function stickyBorderColor(color: CanvasColor, theme: CanvasThemeMode): string {
  return withAlpha(canvasPalette(theme)[color], theme === 'light' ? 0.55 : 0.6);
}

export function isDarkSurface(theme: CanvasThemeMode): boolean {
  return theme === 'dark';
}

export const EXPORT_BACKGROUND = '#ffffff';
export const EXPORT_THEME: CanvasThemeMode = 'light';
