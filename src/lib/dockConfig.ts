/* ============================================================
   NUQTA — Floating Dock configuration
   ------------------------------------------------------------
   Pure vocabulary and validation for the dock. Persistence lives
   in `dockPrefs.ts`; this module has no browser dependencies so
   the migration, preset and spring maths can be tested directly.
   ============================================================ */

export type DockPosition = 'bottom' | 'top' | 'left' | 'right';
export type DockAlignment = 'start' | 'center' | 'end';
export type DockOrientation = 'auto' | 'horizontal' | 'vertical';
export type DockLayout = 'compact' | 'comfortable' | 'spacious';
export type DockSurfaceTheme = 'auto' | 'dark' | 'light';
export type DockSurfaceStyle = 'frosted' | 'translucent' | 'solid' | 'minimal';
export type DockAnimationPreset = 'smooth' | 'responsive' | 'playful' | 'minimal' | 'custom';
export type DockPresetId = 'classic' | 'aceternity' | 'reactbits' | 'minimal' | 'compact' | 'custom';
export type DockItemLabels = 'auto' | 'always' | 'never';
export type DockActiveIndicator = 'dot' | 'background' | 'edge' | 'none';
export type DockIconColor = 'auto' | 'muted' | 'accent';
export type DockTooltipPosition = 'auto' | 'above' | 'below' | 'start' | 'end';
export type DockTooltipBackground = 'auto' | 'glass' | 'solid';

export interface DockAnimationPreferences {
  enabled: boolean;
  preset: DockAnimationPreset;
  speed: number;
  intensity: number;
  hoverTransition: boolean;
  entrance: boolean;
  exit: boolean;
  stiffness: number;
  damping: number;
  mass: number;
}

export interface DockAppearancePreferences {
  theme: DockSurfaceTheme;
  style: DockSurfaceStyle;
  opacity: number;
  blur: number;
  border: boolean;
  borderOpacity: number;
  shadow: number;
  radius: number;
  panelPadding: number;
  iconColor: DockIconColor;
  activeIndicator: DockActiveIndicator;
  activeIndicatorVisible: boolean;
}

export interface DockTooltipPreferences {
  position: DockTooltipPosition;
  delay: number;
  background: DockTooltipBackground;
  textSize: number;
}

export interface DockPreferences {
  version: 2;
  preset: DockPresetId;
  visible: boolean;
  showOnStartup: boolean;
  position: DockPosition;
  alignment: DockAlignment;
  orientation: DockOrientation;
  layout: DockLayout;
  autoHide: boolean;
  autoHideDelay: number;
  hideInFullscreen: boolean;
  magnification: boolean;
  launchBounce: boolean;
  tooltips: boolean;
  labels: DockItemLabels;
  badges: boolean;
  contextMenu: boolean;
  showSeparators: boolean;
  baseItemSize: number;
  maxItemSize: number;
  magnificationStrength: number;
  influenceDistance: number;
  hitArea: number;
  iconLabelGap: number;
  itemSpacing: number;
  panelPadding: number;
  edgeOffset: number;
  maxWidth: number;
  animation: DockAnimationPreferences;
  appearance: DockAppearancePreferences;
  tooltip: DockTooltipPreferences;
  visibleItems: string[];
  itemOrder: string[];
}

export type DockSection =
  | 'general'
  | 'layout'
  | 'icons'
  | 'animation'
  | 'appearance'
  | 'tooltips'
  | 'items'
  | 'advanced';

export const DOCK_MAX_ITEMS = 6;
export const DOCK_DEFAULT_ITEM_IDS = Object.freeze(['today', 'tasks', 'goals']);

export const DOCK_LIMITS = {
  baseItemSize: [28, 64],
  maxItemSize: [36, 90],
  magnificationStrength: [0.4, 2],
  influenceDistance: [40, 240],
  hitArea: [32, 72],
  iconLabelGap: [0, 16],
  itemSpacing: [0, 20],
  panelPadding: [2, 24],
  edgeOffset: [0, 80],
  maxWidth: [0, 1200],
  autoHideDelay: [2, 60],
  tooltipDelay: [0, 1200],
  tooltipTextSize: [9, 15],
  opacity: [0.08, 1],
  blur: [0, 40],
  borderOpacity: [0, 1],
  shadow: [0, 1],
  radius: [8, 36],
  animationSpeed: [0.5, 2],
  animationIntensity: [0.4, 1.6],
  stiffness: [40, 400],
  damping: [4, 60],
  mass: [0.4, 4]
} as const;

const DEFAULT_ANIMATION: DockAnimationPreferences = Object.freeze({
  enabled: true,
  preset: 'smooth',
  speed: 1,
  intensity: 1,
  hoverTransition: true,
  entrance: true,
  exit: true,
  stiffness: 180,
  damping: 24,
  mass: 1
});

const DEFAULT_APPEARANCE: DockAppearancePreferences = Object.freeze({
  theme: 'auto',
  style: 'frosted',
  opacity: 0.9,
  blur: 18,
  border: true,
  borderOpacity: 0.72,
  shadow: 0.55,
  radius: 22,
  panelPadding: 8,
  iconColor: 'auto',
  activeIndicator: 'dot',
  activeIndicatorVisible: true
});

const DEFAULT_TOOLTIP: DockTooltipPreferences = Object.freeze({
  position: 'auto',
  delay: 140,
  background: 'auto',
  textSize: 11
});

export const DEFAULT_DOCK_PREFS: DockPreferences = Object.freeze({
  version: 2,
  preset: 'classic',
  visible: true,
  showOnStartup: true,
  position: 'bottom',
  alignment: 'center',
  orientation: 'auto',
  layout: 'comfortable',
  autoHide: false,
  autoHideDelay: 8,
  hideInFullscreen: false,
  magnification: true,
  launchBounce: false,
  tooltips: true,
  labels: 'auto',
  badges: true,
  contextMenu: true,
  showSeparators: true,
  baseItemSize: 42,
  maxItemSize: 62,
  magnificationStrength: 1,
  influenceDistance: 120,
  hitArea: 44,
  iconLabelGap: 4,
  itemSpacing: 6,
  panelPadding: 8,
  edgeOffset: 18,
  maxWidth: 0,
  animation: DEFAULT_ANIMATION,
  appearance: DEFAULT_APPEARANCE,
  tooltip: DEFAULT_TOOLTIP,
  visibleItems: [...DOCK_DEFAULT_ITEM_IDS],
  itemOrder: [...DOCK_DEFAULT_ITEM_IDS]
});

export const DOCK_ANIMATION_PRESETS: Record<
  Exclude<DockAnimationPreset, 'custom'>,
  Pick<DockAnimationPreferences, 'stiffness' | 'damping' | 'mass' | 'speed' | 'intensity'>
> = {
  smooth: { stiffness: 180, damping: 24, mass: 1, speed: 1, intensity: 1 },
  responsive: { stiffness: 280, damping: 27, mass: 0.9, speed: 1.25, intensity: 1.05 },
  playful: { stiffness: 200, damping: 14, mass: 1, speed: 1.05, intensity: 1.25 },
  minimal: { stiffness: 120, damping: 30, mass: 1.2, speed: 0.8, intensity: 0.7 }
};

export const DOCK_LAYOUTS: Record<DockLayout, { baseItemSize: number; maxItemSize: number; itemSpacing: number; panelPadding: number }> = {
  compact: { baseItemSize: 34, maxItemSize: 46, itemSpacing: 2, panelPadding: 4 },
  comfortable: { baseItemSize: 42, maxItemSize: 62, itemSpacing: 6, panelPadding: 8 },
  spacious: { baseItemSize: 50, maxItemSize: 72, itemSpacing: 10, panelPadding: 12 }
};

type DockPresetConfig = Partial<
  Omit<DockPreferences, 'version' | 'preset' | 'visibleItems' | 'itemOrder' | 'visible' | 'animation' | 'appearance' | 'tooltip'>
> & {
  animation?: Partial<DockAnimationPreferences>;
  appearance?: Partial<DockAppearancePreferences>;
  tooltip?: Partial<DockTooltipPreferences>;
};

function preset(animation: Partial<DockAnimationPreferences>, appearance: Partial<DockAppearancePreferences>, extra: Omit<DockPresetConfig, 'animation' | 'appearance'> = {}): DockPresetConfig {
  return { ...extra, animation: { ...DEFAULT_ANIMATION, ...animation }, appearance: { ...DEFAULT_APPEARANCE, ...appearance } };
}

export const DOCK_PRESETS: Record<Exclude<DockPresetId, 'custom'>, DockPresetConfig> = {
  classic: preset(
    { preset: 'smooth' },
    { style: 'frosted', opacity: 0.9, blur: 18, radius: 22, shadow: 0.55 },
    { layout: 'comfortable', baseItemSize: 42, maxItemSize: 62, influenceDistance: 120, magnificationStrength: 1, itemSpacing: 6, panelPadding: 8, labels: 'auto', tooltips: true, autoHide: false, launchBounce: false }
  ),
  aceternity: preset(
    { preset: 'responsive', speed: 1.15, intensity: 1.08 },
    { style: 'frosted', theme: 'dark', opacity: 0.72, blur: 24, radius: 18, shadow: 0.72, borderOpacity: 0.55, activeIndicator: 'background' },
    { layout: 'comfortable', baseItemSize: 40, maxItemSize: 68, influenceDistance: 150, magnificationStrength: 1.15, itemSpacing: 7, panelPadding: 8, labels: 'never', tooltips: true, autoHide: false, launchBounce: false }
  ),
  reactbits: preset(
    { preset: 'playful', speed: 1.1, intensity: 1.25 },
    { style: 'translucent', opacity: 0.9, blur: 16, radius: 26, shadow: 0.55, iconColor: 'accent', activeIndicator: 'edge' },
    { layout: 'spacious', baseItemSize: 44, maxItemSize: 70, influenceDistance: 140, magnificationStrength: 1.2, itemSpacing: 8, panelPadding: 10, labels: 'always', tooltips: true, autoHide: true, autoHideDelay: 6, launchBounce: true }
  ),
  minimal: preset(
    { preset: 'minimal', speed: 0.8, intensity: 0.7 },
    { style: 'minimal', opacity: 0.28, blur: 6, border: false, borderOpacity: 0.2, shadow: 0.2, radius: 16, panelPadding: 4 },
    { layout: 'compact', baseItemSize: 38, maxItemSize: 48, influenceDistance: 80, magnificationStrength: 0.8, itemSpacing: 3, labels: 'never', tooltips: true, badges: false, autoHide: false, launchBounce: false }
  ),
  compact: preset(
    { preset: 'smooth', speed: 1.1 },
    { style: 'solid', opacity: 0.96, blur: 0, radius: 14, shadow: 0.3, panelPadding: 4 },
    { layout: 'compact', baseItemSize: 34, maxItemSize: 44, influenceDistance: 90, magnificationStrength: 0.9, itemSpacing: 2, labels: 'never', tooltips: true, autoHide: false, launchBounce: false }
  )
};

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;

const boolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const numberIn = (value: unknown, [lo, hi]: readonly [number, number], fallback: number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(hi, Math.max(lo, parsed));
};

const uniqueStrings = (value: unknown, fallback: readonly string[], max = 64): string[] => {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    next.push(item);
    if (next.length >= max) break;
  }
  return next.length ? next : [...fallback];
};

function sanitizeAnimation(value: unknown): DockAnimationPreferences {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    enabled: boolean(record.enabled, DEFAULT_ANIMATION.enabled),
    preset: oneOf(record.preset, ['smooth', 'responsive', 'playful', 'minimal', 'custom'], DEFAULT_ANIMATION.preset),
    speed: numberIn(record.speed, DOCK_LIMITS.animationSpeed, DEFAULT_ANIMATION.speed),
    intensity: numberIn(record.intensity, DOCK_LIMITS.animationIntensity, DEFAULT_ANIMATION.intensity),
    hoverTransition: boolean(record.hoverTransition, DEFAULT_ANIMATION.hoverTransition),
    entrance: boolean(record.entrance, DEFAULT_ANIMATION.entrance),
    exit: boolean(record.exit, DEFAULT_ANIMATION.exit),
    stiffness: numberIn(record.stiffness, DOCK_LIMITS.stiffness, DEFAULT_ANIMATION.stiffness),
    damping: numberIn(record.damping, DOCK_LIMITS.damping, DEFAULT_ANIMATION.damping),
    mass: numberIn(record.mass, DOCK_LIMITS.mass, DEFAULT_ANIMATION.mass)
  };
}

function sanitizeAppearance(value: unknown): DockAppearancePreferences {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    theme: oneOf(record.theme, ['auto', 'dark', 'light'], DEFAULT_APPEARANCE.theme),
    style: oneOf(record.style, ['frosted', 'translucent', 'solid', 'minimal'], DEFAULT_APPEARANCE.style),
    opacity: numberIn(record.opacity, DOCK_LIMITS.opacity, DEFAULT_APPEARANCE.opacity),
    blur: numberIn(record.blur, DOCK_LIMITS.blur, DEFAULT_APPEARANCE.blur),
    border: boolean(record.border, DEFAULT_APPEARANCE.border),
    borderOpacity: numberIn(record.borderOpacity, DOCK_LIMITS.borderOpacity, DEFAULT_APPEARANCE.borderOpacity),
    shadow: numberIn(record.shadow, DOCK_LIMITS.shadow, DEFAULT_APPEARANCE.shadow),
    radius: numberIn(record.radius, DOCK_LIMITS.radius, DEFAULT_APPEARANCE.radius),
    panelPadding: numberIn(record.panelPadding, DOCK_LIMITS.panelPadding, DEFAULT_APPEARANCE.panelPadding),
    iconColor: oneOf(record.iconColor, ['auto', 'muted', 'accent'], DEFAULT_APPEARANCE.iconColor),
    activeIndicator: oneOf(record.activeIndicator, ['dot', 'background', 'edge', 'none'], DEFAULT_APPEARANCE.activeIndicator),
    activeIndicatorVisible: boolean(record.activeIndicatorVisible, DEFAULT_APPEARANCE.activeIndicatorVisible)
  };
}

function sanitizeTooltip(value: unknown): DockTooltipPreferences {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    position: oneOf(record.position, ['auto', 'above', 'below', 'start', 'end'], DEFAULT_TOOLTIP.position),
    delay: numberIn(record.delay, DOCK_LIMITS.tooltipDelay, DEFAULT_TOOLTIP.delay),
    background: oneOf(record.background, ['auto', 'glass', 'solid'], DEFAULT_TOOLTIP.background),
    textSize: numberIn(record.textSize, DOCK_LIMITS.tooltipTextSize, DEFAULT_TOOLTIP.textSize)
  };
}

/** Validate arbitrary stored JSON. Unknown/missing fields fall back per field. */
export function normalizeDockPreferences(value: unknown): DockPreferences {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const base = numberIn(record.baseItemSize, DOCK_LIMITS.baseItemSize, DEFAULT_DOCK_PREFS.baseItemSize);
  const max = Math.max(base, numberIn(record.maxItemSize, DOCK_LIMITS.maxItemSize, DEFAULT_DOCK_PREFS.maxItemSize));
  const visibleItems = uniqueStrings(record.visibleItems, DOCK_DEFAULT_ITEM_IDS, DOCK_MAX_ITEMS);
  const itemOrder = uniqueStrings(record.itemOrder, visibleItems, 64);
  const appearance = sanitizeAppearance(record.appearance);
  const panelPadding = numberIn(record.panelPadding, DOCK_LIMITS.panelPadding, appearance.panelPadding);
  return {
    version: 2,
    preset: oneOf(record.preset, ['classic', 'aceternity', 'reactbits', 'minimal', 'compact', 'custom'], DEFAULT_DOCK_PREFS.preset),
    visible: boolean(record.visible, DEFAULT_DOCK_PREFS.visible),
    showOnStartup: boolean(record.showOnStartup, DEFAULT_DOCK_PREFS.showOnStartup),
    position: oneOf(record.position, ['bottom', 'top', 'left', 'right'], DEFAULT_DOCK_PREFS.position),
    alignment: oneOf(record.alignment, ['start', 'center', 'end'], DEFAULT_DOCK_PREFS.alignment),
    orientation: oneOf(record.orientation, ['auto', 'horizontal', 'vertical'], DEFAULT_DOCK_PREFS.orientation),
    layout: oneOf(record.layout, ['compact', 'comfortable', 'spacious'], DEFAULT_DOCK_PREFS.layout),
    autoHide: boolean(record.autoHide, DEFAULT_DOCK_PREFS.autoHide),
    autoHideDelay: numberIn(record.autoHideDelay, DOCK_LIMITS.autoHideDelay, DEFAULT_DOCK_PREFS.autoHideDelay),
    hideInFullscreen: boolean(record.hideInFullscreen, DEFAULT_DOCK_PREFS.hideInFullscreen),
    magnification: boolean(record.magnification, DEFAULT_DOCK_PREFS.magnification),
    launchBounce: boolean(record.launchBounce, DEFAULT_DOCK_PREFS.launchBounce),
    tooltips: boolean(record.tooltips, DEFAULT_DOCK_PREFS.tooltips),
    labels: oneOf(record.labels, ['auto', 'always', 'never'], DEFAULT_DOCK_PREFS.labels),
    badges: boolean(record.badges, DEFAULT_DOCK_PREFS.badges),
    contextMenu: boolean(record.contextMenu, DEFAULT_DOCK_PREFS.contextMenu),
    showSeparators: boolean(record.showSeparators, DEFAULT_DOCK_PREFS.showSeparators),
    baseItemSize: base,
    maxItemSize: max,
    magnificationStrength: numberIn(record.magnificationStrength, DOCK_LIMITS.magnificationStrength, DEFAULT_DOCK_PREFS.magnificationStrength),
    influenceDistance: numberIn(record.influenceDistance, DOCK_LIMITS.influenceDistance, DEFAULT_DOCK_PREFS.influenceDistance),
    hitArea: numberIn(record.hitArea, DOCK_LIMITS.hitArea, DEFAULT_DOCK_PREFS.hitArea),
    iconLabelGap: numberIn(record.iconLabelGap, DOCK_LIMITS.iconLabelGap, DEFAULT_DOCK_PREFS.iconLabelGap),
    itemSpacing: numberIn(record.itemSpacing, DOCK_LIMITS.itemSpacing, DEFAULT_DOCK_PREFS.itemSpacing),
    panelPadding,
    edgeOffset: numberIn(record.edgeOffset, DOCK_LIMITS.edgeOffset, DEFAULT_DOCK_PREFS.edgeOffset),
    maxWidth: numberIn(record.maxWidth, DOCK_LIMITS.maxWidth, DEFAULT_DOCK_PREFS.maxWidth),
    animation: sanitizeAnimation(record.animation),
    appearance: { ...appearance, panelPadding },
    tooltip: sanitizeTooltip(record.tooltip),
    visibleItems,
    itemOrder
  };
}

export type DockPreferencesPatch = Omit<Partial<DockPreferences>, 'animation' | 'appearance' | 'tooltip'> & {
  animation?: Partial<DockAnimationPreferences>;
  appearance?: Partial<DockAppearancePreferences>;
  tooltip?: Partial<DockTooltipPreferences>;
};

export function mergeDockPreferences(base: DockPreferences, patch: DockPreferencesPatch): DockPreferences {
  const next = {
    ...base,
    ...patch,
    animation: { ...base.animation, ...(patch.animation ?? {}) },
    appearance: { ...base.appearance, ...(patch.appearance ?? {}) },
    tooltip: { ...base.tooltip, ...(patch.tooltip ?? {}) },
    visibleItems: patch.visibleItems ? [...patch.visibleItems] : [...base.visibleItems],
    itemOrder: patch.itemOrder ? [...patch.itemOrder] : [...base.itemOrder]
  };
  return normalizeDockPreferences(next);
}

/** Apply a visual/behaviour preset without discarding the user's chosen destinations. */
export function applyDockPresetToPreferences(base: DockPreferences, id: Exclude<DockPresetId, 'custom'>): DockPreferences {
  const config = DOCK_PRESETS[id];
  return mergeDockPreferences(base, {
    ...config,
    preset: id,
    animation: { ...base.animation, ...(config.animation ?? {}), preset: config.animation?.preset ?? base.animation.preset },
    appearance: { ...base.appearance, ...(config.appearance ?? {}) }
  });
}

export function applyDockLayout(prefs: DockPreferences, layout: DockLayout): DockPreferences {
  return mergeDockPreferences(prefs, { layout, ...DOCK_LAYOUTS[layout], preset: 'custom' });
}

export function applyDockAnimationPreset(
  prefs: DockPreferences,
  id: Exclude<DockAnimationPreset, 'custom'>
): DockPreferences {
  return mergeDockPreferences(prefs, {
    animation: { ...prefs.animation, ...DOCK_ANIMATION_PRESETS[id], preset: id },
    preset: 'custom'
  });
}

export function resetDockSection(prefs: DockPreferences, section: DockSection): DockPreferences {
  const defaults = DEFAULT_DOCK_PREFS;
  switch (section) {
    case 'general':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        visible: defaults.visible,
        showOnStartup: defaults.showOnStartup,
        autoHide: defaults.autoHide,
        autoHideDelay: defaults.autoHideDelay,
        hideInFullscreen: defaults.hideInFullscreen,
        badges: defaults.badges,
        contextMenu: defaults.contextMenu,
        showSeparators: defaults.showSeparators
      });
    case 'layout':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        position: defaults.position,
        alignment: defaults.alignment,
        orientation: defaults.orientation,
        layout: defaults.layout,
        edgeOffset: defaults.edgeOffset,
        maxWidth: defaults.maxWidth,
        itemSpacing: defaults.itemSpacing,
        panelPadding: defaults.panelPadding,
        appearance: { ...prefs.appearance, panelPadding: defaults.panelPadding }
      });
    case 'icons':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        magnification: defaults.magnification,
        baseItemSize: defaults.baseItemSize,
        maxItemSize: defaults.maxItemSize,
        magnificationStrength: defaults.magnificationStrength,
        influenceDistance: defaults.influenceDistance,
        hitArea: defaults.hitArea,
        iconLabelGap: defaults.iconLabelGap
      });
    case 'animation':
      return mergeDockPreferences(prefs, { preset: 'custom', animation: defaults.animation, launchBounce: defaults.launchBounce });
    case 'appearance':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        appearance: defaults.appearance
      });
    case 'tooltips':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        tooltips: defaults.tooltips,
        labels: defaults.labels,
        tooltip: defaults.tooltip
      });
    case 'items':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        visibleItems: [...defaults.visibleItems],
        itemOrder: [...defaults.itemOrder],
        showSeparators: defaults.showSeparators
      });
    case 'advanced':
      return mergeDockPreferences(prefs, {
        preset: 'custom',
        maxWidth: defaults.maxWidth,
        edgeOffset: defaults.edgeOffset,
        animation: {
          ...prefs.animation,
          stiffness: defaults.animation.stiffness,
          damping: defaults.animation.damping,
          mass: defaults.animation.mass,
          speed: defaults.animation.speed,
          intensity: defaults.animation.intensity
        }
      });
  }
}

/** Derive the real damped-spring constants from the understandable controls. */
export function dockSpringParams(animation: DockAnimationPreferences): { omega: number; zeta: number } {
  const mass = Math.max(DOCK_LIMITS.mass[0], animation.mass);
  const omega = Math.min(70, Math.sqrt(Math.max(1, animation.stiffness) / mass) * Math.max(0.1, animation.speed));
  const zeta = Math.min(1.6, Math.max(0.08, animation.damping / (2 * Math.sqrt(Math.max(1, animation.stiffness * mass)))));
  return { omega, zeta };
}

export function resolveDockSelection(
  availableIds: readonly string[],
  prefs: Pick<DockPreferences, 'visibleItems' | 'itemOrder'>
): { visible: string[]; hidden: string[]; order: string[] } {
  const available = new Set(availableIds);
  const selected = prefs.visibleItems.filter((id) => available.has(id)).slice(0, DOCK_MAX_ITEMS);
  if (!selected.length) {
    for (const id of DOCK_DEFAULT_ITEM_IDS) {
      if (available.has(id) && !selected.includes(id) && selected.length < DOCK_MAX_ITEMS) selected.push(id);
    }
  }
  const order = uniqueStrings([...prefs.itemOrder.filter((id) => available.has(id)), ...selected], selected, 128);
  const visible = order.filter((id) => selected.includes(id)).slice(0, DOCK_MAX_ITEMS);
  return {
    visible,
    hidden: availableIds.filter((id) => !selected.includes(id)),
    order
  };
}

export function addDockItem(prefs: DockPreferences, id: string): DockPreferences {
  if (prefs.visibleItems.includes(id) || prefs.visibleItems.length >= DOCK_MAX_ITEMS) return prefs;
  return mergeDockPreferences(prefs, {
    preset: 'custom',
    visibleItems: [...prefs.visibleItems, id],
    itemOrder: [...prefs.itemOrder.filter((item) => item !== id), id]
  });
}

export function removeDockItem(prefs: DockPreferences, id: string): DockPreferences {
  if (prefs.visibleItems.length <= 1 || !prefs.visibleItems.includes(id)) return prefs;
  return mergeDockPreferences(prefs, {
    preset: 'custom',
    visibleItems: prefs.visibleItems.filter((item) => item !== id)
  });
}

export function moveDockItem(prefs: DockPreferences, id: string, delta: -1 | 1): DockPreferences {
  // Reorder the visible sequence, not the raw registry order: hidden destinations
  // may sit between visible ones, and moving across them would look like a no-op.
  const visible = [
    ...prefs.itemOrder.filter((item) => prefs.visibleItems.includes(item)),
    ...prefs.visibleItems.filter((item) => !prefs.itemOrder.includes(item))
  ];
  const current = visible.indexOf(id);
  if (current < 0) return prefs;
  const next = Math.min(visible.length - 1, Math.max(0, current + delta));
  if (next === current) return prefs;
  visible.splice(current, 1);
  visible.splice(next, 0, id);
  const hidden = prefs.itemOrder.filter((item) => !prefs.visibleItems.includes(item));
  return mergeDockPreferences(prefs, { preset: 'custom', itemOrder: [...visible, ...hidden] });
}
