/**
 * NUQTA Canvas — PNG / SVG rendering and export (pure-ish: DOM canvas only at
 * the final rasterisation step). Keeps a single drawing model for both formats.
 */
import type {
  CanvasDocument,
  CanvasElement,
  CanvasPoint,
  CanvasColor,
  CanvasFontFamily,
  LinearElement,
  StickyElement,
  TextElement
} from './model';
import { boundsOfElements } from './geometry';
import {
  EXPORT_BACKGROUND,
  EXPORT_THEME,
  canvasPalette,
  shapeFillColor,
  stickyBackgroundColor,
  stickyBorderColor,
  withAlpha,
  type CanvasThemeMode
} from './palette';
import { getCanvasAssetDataUrl, type CanvasAssetRecord } from './assets';
import { elementCenter, degToRad } from './geometry';

export const EXPORT_PADDING = 40;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function fontStack(family: CanvasFontFamily): string {
  switch (family) {
    case 'serif':
      return "Georgia, 'Times New Roman', serif";
    case 'mono':
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    default:
      return "Inter, 'IBM Plex Sans Arabic', ui-sans-serif, system-ui, sans-serif";
  }
}

export function fontCss(el: CanvasElement): string {
  return `500 ${el.style.fontSize}px ${fontStack(el.style.fontFamily)}`;
}

export function lineHeightFor(el: CanvasElement): number {
  return el.style.fontSize * 1.35;
}

/** Detect the dominant writing direction of a string (first strong character). */
export function isRtlText(text: string): boolean {
  const match = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.exec(text);
  if (!match) return false;
  const firstLatin = /[A-Za-z]/.exec(text);
  if (!firstLatin) return true;
  return match.index < firstLatin.index;
}

let measureContext: CanvasRenderingContext2D | null | undefined;
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  try {
    if (typeof document === 'undefined') {
      measureContext = null;
      return null;
    }
    const canvas = document.createElement('canvas');
    measureContext = canvas.getContext('2d');
  } catch {
    measureContext = null;
  }
  return measureContext;
}

export function measureTextWidth(text: string, font: string, fontSize: number, family: CanvasFontFamily): number {
  const ctx = getMeasureContext();
  if (ctx) {
    try {
      ctx.font = font;
      const width = ctx.measureText(text).width;
      if (Number.isFinite(width) && width >= 0) return width;
    } catch {
      /* fall through */
    }
  }
  const factor = family === 'mono' ? 0.62 : 0.54;
  return text.length * fontSize * factor;
}

/** Greedy word-wrap that also breaks very long tokens and preserves blank lines. */
export function wrapLines(text: string, maxWidth: number, font: string, fontSize: number, family: CanvasFontFamily): string[] {
  const width = Math.max(8, maxWidth);
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph.length === 0) {
      out.push('');
      continue;
    }
    const tokens = paragraph.split(/(\s+)/).filter((t) => t.length > 0);
    let line = '';
    const pushLine = () => {
      out.push(line.replace(/\s+$/g, ''));
      line = '';
    };
    for (const token of tokens) {
      const candidate = line + token;
      if (measureTextWidth(candidate, font, fontSize, family) <= width) {
        line = candidate;
        continue;
      }
      if (line.trim().length > 0) {
        pushLine();
        if (/^\s+$/.test(token)) continue;
      }
      // Very long single token: hard-break by characters.
      let chunk = token;
      if (measureTextWidth(chunk, font, fontSize, family) > width) {
        let piece = '';
        for (const ch of chunk) {
          if (measureTextWidth(piece + ch, font, fontSize, family) > width && piece.length > 0) {
            out.push(piece);
            piece = ch;
          } else {
            piece += ch;
          }
        }
        line = piece;
      } else {
        line = chunk;
      }
    }
    pushLine();
  }
  return out.length > 0 ? out : [''];
}

export function dashArrayFor(el: CanvasElement): string | null {
  if (el.style.strokeStyle === 'solid') return null;
  const w = Math.max(1, el.style.strokeWidth);
  return el.style.strokeStyle === 'dashed' ? `${w * 3} ${w * 2}` : `${w} ${w * 1.8}`;
}

export interface ExportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function exportBounds(doc: CanvasDocument, padding = EXPORT_PADDING): ExportBounds {
  const bounds = boundsOfElements(doc.elements);
  if (!bounds) return { x: 0, y: 0, width: 800, height: 600 };
  return {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: Math.max(1, bounds.width + padding * 2),
    height: Math.max(1, bounds.height + padding * 2)
  };
}

/** Resolve an image element's asset, injecting into a map for batch exports. */
export interface ExportAssetMap {
  [id: string]: string;
}

export function buildAssetMap(assets: Iterable<CanvasAssetRecord> = []): ExportAssetMap {
  const map: ExportAssetMap = {};
  for (const asset of assets) map[asset.id] = asset.dataUrl;
  return map;
}

function resolveAsset(assetId: string, assets?: ExportAssetMap): string | null {
  return assets?.[assetId] ?? getCanvasAssetDataUrl(assetId);
}

function wrapElement(el: TextElement | StickyElement): { lines: string[]; inset: number; maxWidth: number } {
  const inset = el.type === 'sticky' ? 18 : 2;
  const maxWidth = Math.max(8, el.width - inset * 2);
  const lines = wrapLines(el.text, maxWidth, fontCss(el), el.style.fontSize, el.style.fontFamily);
  return { lines, inset, maxWidth };
}

function textLinesSvg(el: TextElement | StickyElement, theme: CanvasThemeMode): string {
  const fill = canvasPalette(theme)[el.style.stroke];
  const { lines, inset } = wrapElement(el);
  const fontSize = el.style.fontSize;
  const lineHeight = lineHeightFor(el);
  const align = el.style.textAlign;
  const rtl = isRtlText(el.text);
  const dir = rtl ? 'rtl' : 'ltr';
  const anchor = align === 'center' ? 'middle' : align === 'right' ? (rtl ? 'start' : 'end') : rtl ? 'end' : 'start';
  const x = align === 'center' ? el.width / 2 : align === 'right' ? el.width - inset : inset;
  const rows = lines
    .map((line, index) => {
      const y = inset + fontSize * 0.95 + index * lineHeight;
      return `<tspan x="${x}" y="${y}">${escapeXml(line)}</tspan>`;
    })
    .join('');
  return `<text font-family="${escapeXml(fontStack(el.style.fontFamily))}" font-size="${fontSize}" font-weight="500" fill="${fill}" text-anchor="${anchor}" direction="${dir}" unicode-bidi="plaintext" xml:space="preserve">${rows}</text>`;
}

function arrowHeadPoints(from: CanvasPoint, to: CanvasPoint, size: number): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = 0.5;
  const p1 = { x: from.x, y: from.y };
  const p2 = { x: from.x + Math.cos(angle + spread) * size, y: from.y + Math.sin(angle + spread) * size };
  const p3 = { x: from.x + Math.cos(angle - spread) * size, y: from.y + Math.sin(angle - spread) * size };
  return `${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`;
}

function elementSvg(el: CanvasElement, theme: CanvasThemeMode, assets?: ExportAssetMap): string {
  const palette = canvasPalette(theme);
  const stroke = palette[el.style.stroke];
  const fill = el.style.fill === 'none' ? 'none' : shapeFillColor(el.style.fill, theme);
  const strokeWidth = el.style.strokeWidth;
  const dash = dashArrayFor(el);
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
  const width = el.width;
  const height = el.height;
  let body = '';

  switch (el.type) {
    case 'rect': {
      const radius = Math.min(el.cornerRadius ?? 0, width / 2, height / 2);
      body = `<rect x="0" y="0" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}/>`;
      break;
    }
    case 'ellipse':
      body = `<ellipse cx="${width / 2}" cy="${height / 2}" rx="${Math.max(1, width / 2)}" ry="${Math.max(1, height / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}/>`;
      break;
    case 'diamond':
      body = `<polygon points="${width / 2},0 ${width},${height / 2} ${width / 2},${height} 0,${height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}/>`;
      break;
    case 'sticky': {
      const bg = stickyBackgroundColor(el.style.fill === 'none' ? 'amber' : el.style.fill, theme);
      const border = stickyBorderColor(el.style.fill === 'none' ? 'amber' : el.style.fill, theme);
      body = `<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${bg}" stroke="${border}" stroke-width="1"/>${textLinesSvg(el, theme)}`;
      break;
    }
    case 'text':
      body = textLinesSvg(el, theme);
      break;
    case 'freedraw': {
      const d = el.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
      body = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;
      break;
    }
    case 'line':
    case 'arrow': {
      const [a, b] = el.points;
      body = `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr}/>`;
      const head = Math.max(10, strokeWidth * 4 + 4);
      if (el.type === 'arrow') {
        const mode = el.arrowhead ?? 'end';
        if (mode === 'end' || mode === 'both') {
          body += `<polygon points="${arrowHeadPoints(b, a, head)}" fill="${stroke}"/>`;
        }
        if (mode === 'both') {
          body += `<polygon points="${arrowHeadPoints(a, b, head)}" fill="${stroke}"/>`;
        }
      }
      break;
    }
    case 'image': {
      const dataUrl = resolveAsset(el.assetId, assets);
      if (dataUrl) {
        body = `<image href="${escapeXml(dataUrl)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none"/>`;
      } else {
        body = `<rect x="0" y="0" width="${width}" height="${height}" rx="8" fill="${withAlpha(palette.muted, 0.14)}" stroke="${palette.muted}" stroke-width="1" stroke-dasharray="4 4"/><text x="${width / 2}" y="${height / 2}" font-family="Inter, sans-serif" font-size="12" fill="${palette.muted}" text-anchor="middle">Image unavailable</text>`;
      }
      break;
    }
  }

  const center = elementCenter(el);
  const transform = `translate(${center.x} ${center.y}) rotate(${el.rotation}) translate(${-width / 2} ${-height / 2})`;
  const opacity = el.opacity < 1 ? ` opacity="${el.opacity}"` : '';
  return `<g data-id="${escapeXml(el.id)}" data-type="${el.type}" transform="${transform}"${opacity}>${body}</g>`;
}

/** Serialize the visible scene (no grid/selection) to a standalone SVG string. */
export function renderDocumentSvg(
  doc: CanvasDocument,
  options: { theme?: CanvasThemeMode; assets?: ExportAssetMap; assetsList?: CanvasAssetRecord[] } = {}
): string {
  const theme = options.theme ?? EXPORT_THEME;
  const assets = options.assets ?? buildAssetMap(options.assetsList);
  const bounds = exportBounds(doc);
  const background = theme === 'dark' ? '#0f1713' : EXPORT_BACKGROUND;
  const body = doc.elements.map((el) => elementSvg(el, theme, assets)).join('');
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(bounds.width)}" height="${Math.ceil(bounds.height)}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}" role="img" aria-label="${escapeXml(doc.title)}">`,
    `<rect x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" fill="${background}"/>`,
    `<g>${body}</g>`,
    `</svg>`
  ].join('');
}

/* ----------------------------------------------------------------------------
   Raster (PNG) renderer
   ---------------------------------------------------------------------------- */

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function pathRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  if (radius <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  theme: CanvasThemeMode,
  inset: number
): void {
  if (el.type !== 'text' && el.type !== 'sticky') return;
  const palette = canvasPalette(theme);
  ctx.save();
  ctx.fillStyle = el.type === 'sticky' ? palette.ink : palette[el.style.stroke];
  ctx.font = fontCss(el);
  ctx.textBaseline = 'alphabetic';
  ctx.direction = isRtlText(el.text) ? 'rtl' : 'ltr';
  const lines = wrapLines(el.text, Math.max(8, el.width - inset * 2), fontCss(el), el.style.fontSize, el.style.fontFamily);
  const lineHeight = lineHeightFor(el);
  const align = el.style.textAlign;
  ctx.textAlign = align;
  const x = align === 'center' ? el.width / 2 : align === 'right' ? el.width - inset : inset;
  lines.forEach((line, index) => {
    const y = inset + el.style.fontSize * 0.95 + index * lineHeight;
    ctx.fillText(line, x, y);
  });
  ctx.restore();
}

function drawElement(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  theme: CanvasThemeMode,
  images: Map<string, HTMLImageElement>
): void {
  const palette = canvasPalette(theme);
  const stroke = palette[el.style.stroke];
  ctx.save();
  ctx.globalAlpha = el.opacity;
  const center = elementCenter(el);
  ctx.translate(center.x, center.y);
  ctx.rotate(degToRad(el.rotation));
  ctx.translate(-el.width / 2, -el.height / 2);
  ctx.lineWidth = el.style.strokeWidth;
  ctx.strokeStyle = stroke;
  ctx.fillStyle = el.style.fill === 'none' ? 'none' : shapeFillColor(el.style.fill, theme);
  const dash = dashArrayFor(el);
  if (dash) ctx.setLineDash(dash.split(' ').map(Number));
  ctx.lineJoin = 'round';
  ctx.lineCap = el.style.strokeStyle === 'dotted' ? 'round' : 'butt';
  const width = el.width;
  const height = el.height;

  switch (el.type) {
    case 'rect': {
      pathRoundRect(ctx, 0, 0, width, height, el.cornerRadius ?? 0);
      if (el.style.fill !== 'none') ctx.fill();
      ctx.stroke();
      break;
    }
    case 'ellipse': {
      ctx.beginPath();
      ctx.ellipse(width / 2, height / 2, Math.max(0.5, width / 2), Math.max(0.5, height / 2), 0, 0, Math.PI * 2);
      if (el.style.fill !== 'none') ctx.fill();
      ctx.stroke();
      break;
    }
    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width, height / 2);
      ctx.lineTo(width / 2, height);
      ctx.lineTo(0, height / 2);
      ctx.closePath();
      if (el.style.fill !== 'none') ctx.fill();
      ctx.stroke();
      break;
    }
    case 'sticky': {
      const color: CanvasColor = el.style.fill === 'none' ? 'amber' : el.style.fill;
      pathRoundRect(ctx, 0, 0, width, height, 10);
      ctx.fillStyle = stickyBackgroundColor(color, theme);
      ctx.fill();
      ctx.strokeStyle = stickyBorderColor(color, theme);
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.stroke();
      drawTextBlock(ctx, el, theme, 18);
      break;
    }
    case 'text':
      drawTextBlock(ctx, el, theme, 2);
      break;
    case 'freedraw': {
      ctx.beginPath();
      el.points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      if (el.points.length === 1) {
        ctx.arc(el.points[0].x, el.points[0].y, Math.max(1, el.style.strokeWidth / 2), 0, Math.PI * 2);
        ctx.fillStyle = stroke;
        ctx.fill();
      } else {
        ctx.stroke();
      }
      break;
    }
    case 'line':
    case 'arrow': {
      const [a, b] = el.points;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (el.type === 'arrow') {
        const head = Math.max(10, el.style.strokeWidth * 4 + 4);
        const mode = el.arrowhead ?? 'end';
        ctx.fillStyle = stroke;
        const drawHead = (from: CanvasPoint, to: CanvasPoint) => {
          // `from` is the tail of the shaft, `to` is the arrow tip; wings sweep back from the tip.
          const angle = Math.atan2(from.y - to.y, from.x - to.x);
          const spread = 0.5;
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(to.x + Math.cos(angle + spread) * head, to.y + Math.sin(angle + spread) * head);
          ctx.lineTo(to.x + Math.cos(angle - spread) * head, to.y + Math.sin(angle - spread) * head);
          ctx.closePath();
          ctx.fill();
        };
        if (mode === 'end' || mode === 'both') drawHead(a, b);
        if (mode === 'both') drawHead(b, a);
      }
      break;
    }
    case 'image': {
      const img = images.get(el.assetId);
      if (img) {
        ctx.drawImage(img, 0, 0, width, height);
      } else {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = palette.muted;
        ctx.lineWidth = 1;
        pathRoundRect(ctx, 0, 0, width, height, 8);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = palette.muted;
        ctx.font = '12px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Image unavailable', width / 2, height / 2);
      }
      break;
    }
  }
  ctx.restore();
}

export interface RasterOptions {
  theme?: CanvasThemeMode;
  assets?: ExportAssetMap;
  assetsList?: CanvasAssetRecord[];
  scale?: number;
  background?: string;
}

/** Draw the scene into a fresh canvas at `scale`×. Returns null without canvas 2D. */
export async function renderDocumentToCanvas(
  doc: CanvasDocument,
  options: RasterOptions = {}
): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined') return null;
  const theme = options.theme ?? EXPORT_THEME;
  const scale = Math.max(0.25, Math.min(4, options.scale ?? 1));
  const bounds = exportBounds(doc);
  const maxDim = 8192;
  let pixelWidth = Math.ceil(bounds.width * scale);
  let pixelHeight = Math.ceil(bounds.height * scale);
  const ratio = Math.min(1, maxDim / Math.max(pixelWidth, pixelHeight));
  pixelWidth = Math.max(1, Math.round(pixelWidth * ratio));
  pixelHeight = Math.max(1, Math.round(pixelHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return null;
  const effScale = pixelWidth / bounds.width;
  ctx.fillStyle = options.background ?? (theme === 'dark' ? '#0f1713' : EXPORT_BACKGROUND);
  ctx.fillRect(0, 0, pixelWidth, pixelHeight);
  ctx.scale(effScale, effScale);
  ctx.translate(-bounds.x, -bounds.y);

  const assetMap = options.assets ?? buildAssetMap(options.assetsList);
  const images = new Map<string, HTMLImageElement>();
  const used = doc.elements.filter((el) => el.type === 'image');
  await Promise.all(
    used.map(async (el) => {
      const url = resolveAsset(el.assetId, assetMap);
      if (!url) return;
      const img = await loadImage(url);
      if (img) images.set(el.assetId, img);
    })
  );
  for (const el of doc.elements) drawElement(ctx, el, theme, images);
  return canvas;
}

export async function renderDocumentPngBlob(
  doc: CanvasDocument,
  options: RasterOptions = {}
): Promise<Blob | null> {
  const canvas = await renderDocumentToCanvas(doc, options);
  if (!canvas) return null;
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

export function sanitizeFileName(title: string): string {
  const cleaned = (title || 'canvas').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 80);
  return cleaned.length > 0 ? cleaned : 'canvas';
}

export function assetMissingCount(doc: CanvasDocument, assets?: ExportAssetMap): number {
  return doc.elements.filter((el) => el.type === 'image' && !resolveAsset(el.assetId, assets)).length;
}
