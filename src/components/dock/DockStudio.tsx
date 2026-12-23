import React, { useEffect, useMemo, useState } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';
import { NuqtaSelect } from '../ui';
import { dialogs } from '../ui/dialogController';
import { AppDock, type DockItem } from './AppDock';
import {
  DOCK_ANIMATION_PRESETS,
  DOCK_DEFAULT_ITEM_IDS,
  DOCK_LAYOUTS,
  DOCK_MAX_ITEMS,
  DOCK_PRESETS,
  applyDockAnimationPreset,
  moveDockItem,
  resolveDockSelection,
  type DockAnimationPreset,
  type DockActiveIndicator,
  type DockAlignment,
  type DockIconColor,
  type DockItemLabels,
  type DockLayout,
  type DockOrientation,
  type DockPosition,
  type DockPreferences,
  type DockPresetId,
  type DockSection,
  type DockSurfaceStyle,
  type DockSurfaceTheme,
  type DockTooltipBackground,
  type DockTooltipPosition
} from '../../lib/dockConfig';
import {
  applyDockPreset as applyDockPresetStore,
  resetDock,
  resetDockSectionToDefault,
  updateDockPrefs,
  useDockPrefs,
  writeDockPrefs
} from '../../lib/dockPrefs';

const SECTIONS: DockSection[] = [
  'general',
  'layout',
  'icons',
  'animation',
  'appearance',
  'tooltips',
  'items',
  'advanced'
];

const SECTION_COPY: Record<DockSection, { en: string; ar: string; blurbEn: string; blurbAr: string }> = {
  general: {
    en: 'General', ar: 'عام',
    blurbEn: 'Visibility, auto-hide, badges and contextual behaviour.',
    blurbAr: 'الظهور والإخفاء التلقائي والشارات والسلوك السياقي.'
  },
  layout: {
    en: 'Position & Layout', ar: 'الموضع والتخطيط',
    blurbEn: 'Place the dock on any edge and choose its resting proportions.',
    blurbAr: 'ضع الشريط على أي حافة واختر أبعاده المريحة.'
  },
  icons: {
    en: 'Icons & Magnification', ar: 'الأيقونات والتكبير',
    blurbEn: 'Size, wave strength and the distance that makes neighbours respond.',
    blurbAr: 'الحجم وقوة الموجة والمسافة التي تجعل الجيران يستجيبون.'
  },
  animation: {
    en: 'Animation & Motion', ar: 'الحركة والرسوم',
    blurbEn: 'Springs, launch feedback and how the surface enters and leaves.',
    blurbAr: 'النوابض وردّ الإطلاق ودخول السطح وخروجه.'
  },
  appearance: {
    en: 'Appearance', ar: 'المظهر',
    blurbEn: 'Surface material, border, shadow and active-item treatment.',
    blurbAr: 'مادة السطح والحدود والظل ومعالجة العنصر النشط.'
  },
  tooltips: {
    en: 'Tooltips & Labels', ar: 'التلميحات والتسميات',
    blurbEn: 'How the dock explains an icon without getting in the way.',
    blurbAr: 'كيف يشرح الشريط الأيقونة دون أن يعيقك.'
  },
  items: {
    en: 'Navigation Items', ar: 'عناصر التنقل',
    blurbEn: 'Choose up to six destinations and arrange their order.',
    blurbAr: 'اختر حتى ستة وجهات ورتّب ترتيبها.'
  },
  advanced: {
    en: 'Advanced', ar: 'متقدم',
    blurbEn: 'Edge offset, width limits and raw spring parameters.',
    blurbAr: 'إزاحة الحافة وحدود العرض ومعاملات النابض.'
  }
};

type ChoiceOption<T extends string> = { value: T; label: string };

function RangeControl({
  label,
  hint,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
  disabled
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const display = Number.isInteger(step) ? String(value) : value.toFixed(step < 0.1 ? 2 : 1);
  return (
    <label className={`dock-control ${disabled ? 'is-disabled' : ''}`}>
      <span className="dock-control-head">
        <span>
          <strong>{label}</strong>
          {hint && <small>{hint}</small>}
        </span>
        <output>{display}{suffix}</output>
      </span>
      <input
        type="range"
        className="dock-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function ToggleControl({
  label,
  hint,
  checked,
  onChange,
  disabled
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`dock-toggle-row ${disabled ? 'is-disabled' : ''}`}>
      <div className="dock-toggle-copy">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </div>
      <input
        type="checkbox"
        className="toggle"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

function SelectControl<T extends string>({
  label,
  hint,
  value,
  options,
  onChange
}: {
  label: string;
  hint?: string;
  value: T;
  options: ChoiceOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="dock-control">
      <span className="dock-control-head">
        <span>
          <strong>{label}</strong>
          {hint && <small>{hint}</small>}
        </span>
      </span>
      <NuqtaSelect value={value} ariaLabel={label} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </NuqtaSelect>
    </div>
  );
}

function SectionHeader({
  section,
  isAr,
  onReset
}: {
  section: DockSection;
  isAr: boolean;
  onReset: () => void;
}) {
  const copy = SECTION_COPY[section];
  return (
    <div className="dock-section-head">
      <div>
        <h3>{isAr ? copy.ar : copy.en}</h3>
        <p>{isAr ? copy.blurbAr : copy.blurbEn}</p>
      </div>
      <button type="button" className="btn small subtle" onClick={onReset}>
        <NuqtaIcon name="restore" className="w-3.5 h-3.5" />
        <span>{isAr ? 'إعادة ضبط القسم' : 'Reset section'}</span>
      </button>
    </div>
  );
}

export interface DockStudioProps {
  items: DockItem[];
  isAr: boolean;
}

/**
 * Appearance → Navigation Dock. The preview is the real `AppDock`, driven by the
 * same preference object the application uses, so the studio cannot show a
 * configuration the running dock cannot produce.
 */
export const DockStudio: React.FC<DockStudioProps> = ({ items, isAr }) => {
  const prefs = useDockPrefs();
  const [section, setSection] = useState<DockSection>('general');
  const [previewActive, setPreviewActive] = useState<string>(items[0]?.id ?? 'today');

  const selection = useMemo(
    () => resolveDockSelection(items.map((item) => item.id), prefs),
    [items, prefs]
  );
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const previewItems = selection.visible
    .map((id) => itemById.get(id))
    .filter((item): item is DockItem => Boolean(item));
  const previewActiveId = previewItems.some((item) => item.id === previewActive)
    ? previewActive
    : previewItems[0]?.id ?? 'today';

  useEffect(() => {
    if (previewActive !== previewActiveId) setPreviewActive(previewActiveId);
  }, [previewActive, previewActiveId]);

  const set = (patch: Partial<DockPreferences>) => updateDockPrefs(patch);
  const setAnimation = (patch: Partial<DockPreferences['animation']>) =>
    updateDockPrefs({ animation: { ...prefs.animation, ...patch } });
  const setAppearance = (patch: Partial<DockPreferences['appearance']>) =>
    updateDockPrefs({ appearance: { ...prefs.appearance, ...patch } });
  const setTooltip = (patch: Partial<DockPreferences['tooltip']>) =>
    updateDockPrefs({ tooltip: { ...prefs.tooltip, ...patch } });

  const applyLayout = (layout: DockLayout) => {
    const values = DOCK_LAYOUTS[layout];
    updateDockPrefs({
      layout,
      ...values,
      appearance: { ...prefs.appearance, panelPadding: values.panelPadding }
    });
  };

  const applyPreset = (id: Exclude<DockPresetId, 'custom'>) => applyDockPresetStore(id);
  const restoreAll = async () => {
    const ok = await dialogs.confirm({
      title: isAr ? 'استعادة إعدادات الشريط الافتراضية؟' : 'Restore dock defaults?',
      description: isAr
        ? 'سيعود الموضع والمظهر والحركة وعناصر التنقل إلى الإعدادات الأصلية. لا يمكن التراجع.'
        : 'Position, appearance, motion and navigation items will return to their original settings. This cannot be undone.',
      confirmLabel: isAr ? 'استعادة' : 'Restore',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel',
      tone: 'danger'
    });
    if (ok) resetDock();
  };

  const moveItem = (id: string, delta: -1 | 1) => {
    const next = moveDockItem(prefs, id, delta);
    if (next !== prefs) writeDockPrefs(next);
  };

  const addItem = (id: string) => {
    if (prefs.visibleItems.length >= DOCK_MAX_ITEMS || prefs.visibleItems.includes(id)) return;
    set({
      visibleItems: [...prefs.visibleItems, id],
      itemOrder: [...prefs.itemOrder.filter((item) => item !== id), id]
    });
  };

  const removeItem = (id: string) => {
    if (prefs.visibleItems.length <= 1) return;
    set({ visibleItems: prefs.visibleItems.filter((item) => item !== id) });
  };

  const restoreDefaultOrder = () => {
    const selected = selection.visible;
    const defaults = DOCK_DEFAULT_ITEM_IDS.filter((id) => selection.visible.includes(id));
    set({
      itemOrder: [...defaults, ...selected.filter((id) => !defaults.includes(id))]
    });
  };

  const restoreDefaultItems = () => {
    set({
      visibleItems: [...DOCK_DEFAULT_ITEM_IDS],
      itemOrder: [...DOCK_DEFAULT_ITEM_IDS]
    });
  };

  const availableGroups = useMemo(() => {
    const groups = new Map<string, DockItem[]>();
    for (const item of items) {
      if (selection.visible.includes(item.id)) continue;
      const key = item.groupLabel ?? item.group ?? 'other';
      const list = groups.get(key) ?? [];
      list.push(item);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [items, selection.visible]);

  const isPreset = prefs.preset !== 'custom';

  return (
    <section className="panel settings-section dock-studio" id="dock-studio">
      <div className="dock-studio-head">
        <div>
          <h2>{isAr ? 'شريط التنقل العائم' : 'Navigation Dock'}</h2>
          <p>
            {isAr
              ? 'شريط macOS عائم قابل للتخصيص بالكامل. غيّر الشكل والحركة والموضع والعناصر، وشاهد النتيجة مباشرة.'
              : 'A fully customisable floating macOS-style dock. Shape its motion, position and contents, and see every change live.'}
          </p>
        </div>
        <div className="dock-studio-actions">
          <button
            type="button"
            className="btn small subtle"
            onClick={() => applyPreset(isPreset ? (prefs.preset as Exclude<DockPresetId, 'custom'>) : 'classic')}
          >
            <NuqtaIcon name="restore" className="w-3.5 h-3.5" />
            <span>{isAr ? 'استعادة الإعداد المسبق' : 'Restore preset'}</span>
          </button>
          <button type="button" className="btn small subtle" onClick={restoreAll}>
            <NuqtaIcon name="undo" className="w-3.5 h-3.5" />
            <span>{isAr ? 'الإعدادات الافتراضية' : 'Dock defaults'}</span>
          </button>
        </div>
      </div>

      <div className="dock-preset-row" role="group" aria-label={isAr ? 'إعدادات الشريط المسبقة' : 'Dock presets'}>
        {(Object.keys(DOCK_PRESETS) as Exclude<DockPresetId, 'custom'>[]).map((id) => (
          <button
            key={id}
            type="button"
            className={`dock-preset ${prefs.preset === id ? 'is-active' : ''}`}
            aria-pressed={prefs.preset === id}
            onClick={() => applyPreset(id)}
          >
            <span className="dock-preset-dot" data-preset={id} aria-hidden="true" />
            <span>{isAr
              ? { classic: 'كلاسيكي', aceternity: 'Aceternity', reactbits: 'React Bits', minimal: 'بسيط', compact: 'مضغوط' }[id]
              : { classic: 'Classic macOS', aceternity: 'Aceternity', reactbits: 'React Bits', minimal: 'Minimal', compact: 'Compact' }[id]}</span>
          </button>
        ))}
        {prefs.preset === 'custom' && (
          <span className="dock-preset-custom">{isAr ? 'مخصص' : 'Custom'}</span>
        )}
      </div>

      <div className="dock-preview-shell">
        <div className="dock-preview-stage" data-position={prefs.position} data-theme={prefs.appearance.theme}>
          <div className="dock-preview-top">
            <span className="dock-preview-kicker">
              <span className="dock-preview-live" aria-hidden="true" />
              {isAr ? 'معاينة مباشرة' : 'Live preview'}
            </span>
            {!prefs.visible && (
              <span className="dock-preview-hidden">
                {isAr ? 'مخفي في التطبيق' : 'Hidden in app'}
              </span>
            )}
          </div>
          <div className="dock-preview-note">
            {isAr ? 'مرّر المؤشر فوق الأيقونات لتجربة موجة التكبير.' : 'Move the pointer across the icons to test the magnification wave.'}
          </div>
          <AppDock
            items={previewItems}
            activeId={previewActiveId as never}
            onNavigate={(id) => setPreviewActive(id)}
            isAr={isAr}
            prefs={prefs}
            mode="preview"
            onCustomize={() => setSection('general')}
          />
        </div>
      </div>

      <div className="dock-studio-tabs" role="tablist" aria-label={isAr ? 'أقسام إعدادات الشريط' : 'Dock settings sections'}>
        {SECTIONS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            id={`dock-tab-${item}`}
            aria-selected={section === item}
            aria-controls={`dock-panel-${item}`}
            tabIndex={section === item ? 0 : -1}
            className={section === item ? 'is-active' : ''}
            onClick={() => setSection(item)}
          >
            {isAr ? SECTION_COPY[item].ar : SECTION_COPY[item].en}
          </button>
        ))}
      </div>

      <div
        className="dock-studio-body"
        role="tabpanel"
        id={`dock-panel-${section}`}
        aria-labelledby={`dock-tab-${section}`}
      >
        <SectionHeader
          section={section}
          isAr={isAr}
          onReset={() => resetDockSectionToDefault(section)}
        />

        {section === 'general' && (
          <div className="dock-studio-grid">
            <ToggleControl
              label={isAr ? 'إظهار الشريط' : 'Show dock'}
              hint={isAr ? 'أطفئه لإخفاء الشريط بالكامل.' : 'Turn it off to remove the dock from the app.'}
              checked={prefs.visible}
              onChange={(visible) => set({ visible })}
            />
            <ToggleControl
              label={isAr ? 'إظهار عند بدء التشغيل' : 'Show on startup'}
              hint={isAr ? 'عند الإيقاف ينتظر الشريط حتى تستدعيه.' : 'When off, the dock waits in the activation strip until you reveal it.'}
              checked={prefs.showOnStartup}
              onChange={(showOnStartup) => set({ showOnStartup })}
            />
            <ToggleControl
              label={isAr ? 'الإخفاء التلقائي' : 'Auto-hide'}
              hint={isAr ? 'ينزلق الشريط بعيدًا بعد فترة خمول.' : 'Slides away after a period of inactivity.'}
              checked={prefs.autoHide}
              onChange={(autoHide) => set({ autoHide })}
            />
            <RangeControl
              label={isAr ? 'مدة الإخفاء التلقائي' : 'Auto-hide delay'}
              hint={isAr ? 'كم ينتظر قبل الانزلاق.' : 'How long it waits before sliding away.'}
              value={prefs.autoHideDelay}
              min={2}
              max={30}
              step={1}
              suffix={isAr ? ' ث' : 's'}
              disabled={!prefs.autoHide}
              onChange={(autoHideDelay) => set({ autoHideDelay })}
            />
            <ToggleControl
              label={isAr ? 'الإخفاء في ملء الشاشة' : 'Hide in fullscreen'}
              hint={isAr ? 'يختفي أثناء ملء الشاشة ويعود عند الخروج.' : 'Steps away while the browser is fullscreen, then returns.'}
              checked={prefs.hideInFullscreen}
              onChange={(hideInFullscreen) => set({ hideInFullscreen })}
            />
            <ToggleControl
              label={isAr ? 'الشارات' : 'Badges'}
              hint={isAr ? 'عدّادات المهام الحالية على أيقونة النظرة العامة.' : 'Existing counts on the Overview icon.'}
              checked={prefs.badges}
              onChange={(badges) => set({ badges })}
            />
            <ToggleControl
              label={isAr ? 'القائمة السياقية' : 'Context menu'}
              hint={isAr ? 'انقر بالزر الأيمن أو Shift+F10 على أي عنصر.' : 'Right-click or Shift+F10 any item for actions.'}
              checked={prefs.contextMenu}
              onChange={(contextMenu) => set({ contextMenu })}
            />
            <ToggleControl
              label={isAr ? 'فواصل المجموعات' : 'Group separators'}
              hint={isAr ? 'خط رفيع بين وجهات من أقسام مختلفة.' : 'A hairline between destinations from different sections.'}
              checked={prefs.showSeparators}
              onChange={(showSeparators) => set({ showSeparators })}
            />
          </div>
        )}

        {section === 'layout' && (
          <div className="dock-studio-stack">
            <div className="dock-position-grid" role="radiogroup" aria-label={isAr ? 'موضع الشريط' : 'Dock position'}>
              {([
                ['bottom', isAr ? 'أسفل' : 'Bottom'],
                ['top', isAr ? 'أعلى' : 'Top'],
                ['left', isAr ? 'يسار' : 'Left'],
                ['right', isAr ? 'يمين' : 'Right']
              ] as [DockPosition, string][]).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.position === value}
                  className={prefs.position === value ? 'is-active' : ''}
                  onClick={() => set({ position: value })}
                >
                  <span className={`dock-position-icon is-${value}`} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <div className="dock-studio-grid">
              <SelectControl<DockAlignment>
                label={isAr ? 'المحاذاة' : 'Alignment'}
                hint={isAr ? 'تبدأ وتنتهي حسب اتجاه الكتابة.' : 'Start and end follow the writing direction.'}
                value={prefs.alignment}
                options={[
                  { value: 'start', label: isAr ? 'البداية' : 'Start' },
                  { value: 'center', label: isAr ? 'الوسط' : 'Center' },
                  { value: 'end', label: isAr ? 'النهاية' : 'End' }
                ]}
                onChange={(alignment) => set({ alignment })}
              />
              <SelectControl<DockOrientation>
                label={isAr ? 'الاتجاه' : 'Orientation'}
                hint={isAr ? 'تلقائي يتبع الحافة المختارة.' : 'Auto follows the chosen edge.'}
                value={prefs.orientation}
                options={[
                  { value: 'auto', label: isAr ? 'تلقائي' : 'Automatic' },
                  { value: 'horizontal', label: isAr ? 'أفقي' : 'Horizontal' },
                  { value: 'vertical', label: isAr ? 'عمودي' : 'Vertical' }
                ]}
                onChange={(orientation) => set({ orientation })}
              />
              <SelectControl<DockLayout>
                label={isAr ? 'الحجم' : 'Density'}
                hint={isAr ? 'يضبط الحشو والمسافات والأحجام.' : 'Sets padding, spacing and item sizes together.'}
                value={prefs.layout}
                options={[
                  { value: 'compact', label: isAr ? 'مضغوط' : 'Compact' },
                  { value: 'comfortable', label: isAr ? 'مريح' : 'Comfortable' },
                  { value: 'spacious', label: isAr ? 'واسع' : 'Spacious' }
                ]}
                onChange={applyLayout}
              />
              <RangeControl
                label={isAr ? 'المسافة من الحافة' : 'Edge offset'}
                value={prefs.edgeOffset}
                min={0}
                max={80}
                step={1}
                suffix="px"
                onChange={(edgeOffset) => set({ edgeOffset })}
              />
              <RangeControl
                label={isAr ? 'أقصى عرض' : 'Maximum width'}
                hint={isAr ? 'صفر يعني بلا حد.' : 'Zero means no width limit.'}
                value={prefs.maxWidth}
                min={0}
                max={1000}
                step={10}
                suffix="px"
                onChange={(maxWidth) => set({ maxWidth })}
              />
              <RangeControl
                label={isAr ? 'مسافة العناصر' : 'Item spacing'}
                value={prefs.itemSpacing}
                min={0}
                max={20}
                step={1}
                suffix="px"
                onChange={(itemSpacing) => set({ itemSpacing })}
              />
              <RangeControl
                label={isAr ? 'الحشو الداخلي' : 'Panel padding'}
                value={prefs.panelPadding}
                min={2}
                max={24}
                step={1}
                suffix="px"
                onChange={(panelPadding) => set({ panelPadding, appearance: { ...prefs.appearance, panelPadding } })}
              />
            </div>
          </div>
        )}

        {section === 'icons' && (
          <div className="dock-studio-grid">
            <ToggleControl
              label={isAr ? 'تكبير قرب المؤشر' : 'Pointer magnification'}
              hint={isAr ? 'موجة حقيقية تتحرك حسب المسافة.' : 'A real distance-based wave, not a single icon hover.'}
              checked={prefs.magnification}
              onChange={(magnification) => set({ magnification })}
            />
            <RangeControl
              label={isAr ? 'حجم الأيقونة الأساسي' : 'Base icon size'}
              value={prefs.baseItemSize}
              min={28}
              max={64}
              step={1}
              suffix="px"
              onChange={(baseItemSize) => set({ baseItemSize, maxItemSize: Math.max(baseItemSize, prefs.maxItemSize) })}
            />
            <RangeControl
              label={isAr ? 'أقصى حجم' : 'Maximum size'}
              value={prefs.maxItemSize}
              min={36}
              max={90}
              step={1}
              suffix="px"
              onChange={(maxItemSize) => set({ maxItemSize: Math.max(prefs.baseItemSize, maxItemSize) })}
            />
            <RangeControl
              label={isAr ? 'قوة التكبير' : 'Magnification strength'}
              hint={isAr ? 'شكل المنحنى دون تغيير مدى التأثير.' : 'Bends the curve without changing its range.'}
              value={prefs.magnificationStrength}
              min={0.4}
              max={2}
              step={0.05}
              suffix="×"
              onChange={(magnificationStrength) => set({ magnificationStrength })}
            />
            <RangeControl
              label={isAr ? 'مدى التأثير' : 'Influence distance'}
              hint={isAr ? 'إلى أي مدى تصل موجة المؤشر.' : 'How far the pointer wave reaches.'}
              value={prefs.influenceDistance}
              min={40}
              max={240}
              step={2}
              suffix="px"
              onChange={(influenceDistance) => set({ influenceDistance })}
            />
            <RangeControl
              label={isAr ? 'مساحة اللمس' : 'Hit area'}
              hint={isAr ? 'الحد الأدنى لهدف النقر.' : 'Minimum target size.'}
              value={prefs.hitArea}
              min={32}
              max={72}
              step={1}
              suffix="px"
              onChange={(hitArea) => set({ hitArea })}
            />
            <RangeControl
              label={isAr ? 'المسافة إلى التسمية' : 'Icon-to-label gap'}
              value={prefs.iconLabelGap}
              min={0}
              max={16}
              step={1}
              suffix="px"
              onChange={(iconLabelGap) => set({ iconLabelGap })}
            />
          </div>
        )}

        {section === 'animation' && (
          <div className="dock-studio-stack">
            <div className="dock-studio-grid">
              <ToggleControl
                label={isAr ? 'تفعيل الحركة' : 'Enable animations'}
                hint={isAr ? 'عند الإيقاف يبقى الشكل والمعلومات كاملة.' : 'When off, every state remains visible without movement.'}
                checked={prefs.animation.enabled}
                onChange={(enabled) => setAnimation({ enabled })}
              />
              <SelectControl<DockAnimationPreset>
                label={isAr ? 'إيقاع الحركة' : 'Motion preset'}
                value={prefs.animation.preset}
                options={[
                  ...(Object.keys(DOCK_ANIMATION_PRESETS) as Exclude<DockAnimationPreset, 'custom'>[]).map((id) => ({
                    value: id as DockAnimationPreset,
                    label: isAr
                      ? { smooth: 'هادئ', responsive: 'سريع', playful: 'مرح', minimal: 'خفيف' }[id]
                      : { smooth: 'Smooth', responsive: 'Responsive', playful: 'Playful', minimal: 'Minimal' }[id]
                  })),
                  ...(prefs.animation.preset === 'custom' ? [{ value: 'custom' as DockAnimationPreset, label: isAr ? 'مخصص' : 'Custom' }] : [])
                ]}
                onChange={(preset) => {
                  if (preset === 'custom') return;
                  updateDockPrefs(applyDockAnimationPreset(prefs, preset));
                }}
              />
              <RangeControl
                label={isAr ? 'سرعة الحركة' : 'Animation speed'}
                value={prefs.animation.speed}
                min={0.5}
                max={2}
                step={0.05}
                suffix="×"
                onChange={(speed) => setAnimation({ speed, preset: 'custom' })}
              />
              <RangeControl
                label={isAr ? 'شدة الحركة' : 'Animation intensity'}
                hint={isAr ? 'تتحكم في ردّ الإطلاق ومدى التعبير.' : 'Controls launch feedback and expressive distance.'}
                value={prefs.animation.intensity}
                min={0.4}
                max={1.6}
                step={0.05}
                suffix="×"
                onChange={(intensity) => setAnimation({ intensity, preset: 'custom' })}
              />
              <ToggleControl
                label={isAr ? 'انتقال التحويم' : 'Hover transition'}
                checked={prefs.animation.hoverTransition}
                onChange={(hoverTransition) => setAnimation({ hoverTransition })}
              />
              <ToggleControl
                label={isAr ? 'حركة الدخول' : 'Entrance animation'}
                checked={prefs.animation.entrance}
                onChange={(entrance) => setAnimation({ entrance })}
              />
              <ToggleControl
                label={isAr ? 'حركة الخروج' : 'Exit animation'}
                checked={prefs.animation.exit}
                onChange={(exit) => setAnimation({ exit })}
              />
              <ToggleControl
                label={isAr ? 'ردّ الإطلاق' : 'Launch bounce'}
                hint={isAr ? 'قفزة قصيرة عند فتح وجهة.' : 'A short bounce when a destination opens.'}
                checked={prefs.launchBounce}
                onChange={(launchBounce) => set({ launchBounce })}
              />
            </div>
            <details className="dock-advanced-details">
              <summary>{isAr ? 'معاملات النابض المتقدمة' : 'Advanced spring parameters'}</summary>
              <div className="dock-studio-grid">
                <RangeControl label={isAr ? 'الصلابة' : 'Stiffness'} value={prefs.animation.stiffness} min={40} max={400} step={5} suffix="" onChange={(stiffness) => setAnimation({ stiffness, preset: 'custom' })} />
                <RangeControl label={isAr ? 'التخميد' : 'Damping'} value={prefs.animation.damping} min={4} max={60} step={1} suffix="" onChange={(damping) => setAnimation({ damping, preset: 'custom' })} />
                <RangeControl label={isAr ? 'الكتلة' : 'Mass'} value={prefs.animation.mass} min={0.4} max={4} step={0.1} suffix="" onChange={(mass) => setAnimation({ mass, preset: 'custom' })} />
              </div>
            </details>
          </div>
        )}

        {section === 'appearance' && (
          <div className="dock-studio-grid">
            <SelectControl<DockSurfaceTheme>
              label={isAr ? 'سمة السطح' : 'Surface theme'}
              value={prefs.appearance.theme}
              options={[
                { value: 'auto', label: isAr ? 'تلقائي مع التطبيق' : 'Automatic' },
                { value: 'dark', label: isAr ? 'داكن' : 'Dark' },
                { value: 'light', label: isAr ? 'فاتح' : 'Light' }
              ]}
              onChange={(theme) => setAppearance({ theme })}
            />
            <SelectControl<DockSurfaceStyle>
              label={isAr ? 'نمط السطح' : 'Surface style'}
              value={prefs.appearance.style}
              options={[
                { value: 'frosted', label: isAr ? 'زجاج ضبابي' : 'Frosted glass' },
                { value: 'translucent', label: isAr ? 'شفاف' : 'Translucent' },
                { value: 'solid', label: isAr ? 'صلب' : 'Solid' },
                { value: 'minimal', label: isAr ? 'بسيط جدًا' : 'Minimal' }
              ]}
              onChange={(style) => setAppearance({ style })}
            />
            <RangeControl label={isAr ? 'شفافية الخلفية' : 'Background opacity'} value={prefs.appearance.opacity} min={0.08} max={1} step={0.01} suffix="×" onChange={(opacity) => setAppearance({ opacity })} />
            <RangeControl label={isAr ? 'شدة الضباب' : 'Blur intensity'} value={prefs.appearance.blur} min={0} max={40} step={1} suffix="px" onChange={(blur) => setAppearance({ blur })} />
            <RangeControl label={isAr ? 'استدارة الزوايا' : 'Corner radius'} value={prefs.appearance.radius} min={8} max={36} step={1} suffix="px" onChange={(radius) => setAppearance({ radius })} />
            <RangeControl label={isAr ? 'شدة الظل' : 'Shadow intensity'} value={prefs.appearance.shadow} min={0} max={1} step={0.01} suffix="×" onChange={(shadow) => setAppearance({ shadow })} />
            <ToggleControl label={isAr ? 'حدود السطح' : 'Surface border'} checked={prefs.appearance.border} onChange={(border) => setAppearance({ border })} />
            <RangeControl label={isAr ? 'شفافية الحدود' : 'Border opacity'} value={prefs.appearance.borderOpacity} min={0} max={1} step={0.01} suffix="×" disabled={!prefs.appearance.border} onChange={(borderOpacity) => setAppearance({ borderOpacity })} />
            <RangeControl label={isAr ? 'الحشو الداخلي' : 'Surface padding'} value={prefs.panelPadding} min={2} max={24} step={1} suffix="px" onChange={(panelPadding) => set({ panelPadding, appearance: { ...prefs.appearance, panelPadding } })} />
            <SelectControl<DockIconColor>
              label={isAr ? 'لون الأيقونات' : 'Icon colour'}
              value={prefs.appearance.iconColor}
              options={[
                { value: 'auto', label: isAr ? 'تلقائي' : 'Automatic' },
                { value: 'muted', label: isAr ? 'هادئ' : 'Muted' },
                { value: 'accent', label: isAr ? 'لون التطبيق' : 'App accent' }
              ]}
              onChange={(iconColor) => setAppearance({ iconColor })}
            />
            <SelectControl<DockActiveIndicator>
              label={isAr ? 'مؤشر العنصر النشط' : 'Active indicator'}
              value={prefs.appearance.activeIndicator}
              options={[
                { value: 'dot', label: isAr ? 'نقطة' : 'Dot' },
                { value: 'background', label: isAr ? 'خلفية' : 'Background' },
                { value: 'edge', label: isAr ? 'حافة' : 'Edge marker' },
                { value: 'none', label: isAr ? 'بلا مؤشر' : 'None' }
              ]}
              onChange={(activeIndicator) => setAppearance({ activeIndicator })}
            />
            <ToggleControl label={isAr ? 'إظهار المؤشر' : 'Show active indicator'} checked={prefs.appearance.activeIndicatorVisible} onChange={(activeIndicatorVisible) => setAppearance({ activeIndicatorVisible })} />
          </div>
        )}

        {section === 'tooltips' && (
          <div className="dock-studio-grid">
            <ToggleControl label={isAr ? 'تلميحات الأيقونات' : 'Tooltips'} hint={isAr ? 'تظهر فوق العنصر الذي يحمل مؤشر الكتابة.' : 'Shown above the item under the pointer or keyboard focus.'} checked={prefs.tooltips} onChange={(tooltips) => set({ tooltips })} />
            <SelectControl<DockItemLabels>
              label={isAr ? 'التسميات' : 'Item labels'}
              hint={isAr ? 'تلقائي يعني على شاشات اللمس فقط.' : 'Automatic means touch layouts only.'}
              value={prefs.labels}
              options={[
                { value: 'auto', label: isAr ? 'تلقائي' : 'Automatic' },
                { value: 'always', label: isAr ? 'دائمًا' : 'Always' },
                { value: 'never', label: isAr ? 'أبدًا' : 'Never' }
              ]}
              onChange={(labels) => set({ labels })}
            />
            <RangeControl label={isAr ? 'تأخير التلميح' : 'Tooltip delay'} value={prefs.tooltip.delay} min={0} max={1200} step={20} suffix="ms" onChange={(delay) => setTooltip({ delay })} />
            <RangeControl label={isAr ? 'حجم نص التلميح' : 'Tooltip text size'} value={prefs.tooltip.textSize} min={9} max={15} step={1} suffix="px" onChange={(textSize) => setTooltip({ textSize })} />
            <SelectControl<DockTooltipPosition>
              label={isAr ? 'موضع التلميح' : 'Tooltip position'}
              value={prefs.tooltip.position}
              options={[
                { value: 'auto', label: isAr ? 'تلقائي حسب الحافة' : 'Auto by edge' },
                { value: 'above', label: isAr ? 'أعلى' : 'Above' },
                { value: 'below', label: isAr ? 'أسفل' : 'Below' },
                { value: 'start', label: isAr ? 'البداية' : 'Start side' },
                { value: 'end', label: isAr ? 'النهاية' : 'End side' }
              ]}
              onChange={(position) => setTooltip({ position })}
            />
            <SelectControl<DockTooltipBackground>
              label={isAr ? 'خلفية التلميح' : 'Tooltip surface'}
              value={prefs.tooltip.background}
              options={[
                { value: 'auto', label: isAr ? 'تلقائي' : 'Automatic' },
                { value: 'glass', label: isAr ? 'زجاج' : 'Glass' },
                { value: 'solid', label: isAr ? 'صلب' : 'Solid' }
              ]}
              onChange={(background) => setTooltip({ background })}
            />
          </div>
        )}

        {section === 'items' && (
          <div className="dock-items-studio">
            <div className="dock-items-column">
              <div className="dock-items-heading">
                <div>
                  <h3>{isAr ? 'في الشريط' : 'In the dock'}</h3>
                  <p>{isAr ? `${selection.visible.length} من ${DOCK_MAX_ITEMS} عناصر` : `${selection.visible.length} of ${DOCK_MAX_ITEMS} items`}</p>
                </div>
                <div className="dock-items-actions">
                  <button type="button" className="btn small subtle" onClick={restoreDefaultOrder}>{isAr ? 'الترتيب الافتراضي' : 'Default order'}</button>
                  <button type="button" className="btn small subtle" onClick={restoreDefaultItems}>{isAr ? 'العناصر الافتراضية' : 'Default items'}</button>
                </div>
              </div>
              <ol className="dock-selected-list">
                {selection.visible.map((id, index) => {
                  const item = itemById.get(id);
                  if (!item) return null;
                  return (
                    <li key={id} className="dock-selected-row">
                      <span className="dock-selected-index">{index + 1}</span>
                      <span className="dock-selected-icon"><NuqtaIcon name={item.icon} className="w-4 h-4" /></span>
                      <span className="dock-selected-copy">
                        <strong>{item.label}</strong>
                        <small>{item.groupLabel}</small>
                      </span>
                      <span className="dock-selected-controls">
                        <button type="button" className="dock-order-button" aria-label={isAr ? `تحريك ${item.label} للأعلى` : `Move ${item.label} up`} disabled={index === 0} onClick={() => moveItem(id, -1)}>
                          <NuqtaIcon name="chevronDown" className="w-3 h-3 rotate-180" />
                        </button>
                        <button type="button" className="dock-order-button" aria-label={isAr ? `تحريك ${item.label} للأسفل` : `Move ${item.label} down`} disabled={index === selection.visible.length - 1} onClick={() => moveItem(id, 1)}>
                          <NuqtaIcon name="chevronDown" className="w-3 h-3" />
                        </button>
                        <button type="button" className="dock-order-button is-remove" aria-label={isAr ? `إزالة ${item.label}` : `Remove ${item.label}`} disabled={selection.visible.length <= 1} onClick={() => removeItem(id)}>
                          <NuqtaIcon name="close" className="w-3 h-3" />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="dock-items-hint">
                {isAr ? 'يمكنك إضافة حتى ست وجهات. لا يمكن إزالة العنصر الأخير.' : 'Add up to six destinations. The last remaining item cannot be removed.'}
              </p>
            </div>
            <div className="dock-items-column">
              <div className="dock-items-heading">
                <div>
                  <h3>{isAr ? 'وجهات متاحة' : 'Available destinations'}</h3>
                  <p>{isAr ? 'من نفس سجل التنقل، وليس من قائمة ثانية.' : 'From the same navigation registry, not a second list.'}</p>
                </div>
              </div>
              {availableGroups.map(([group, groupItems]) => (
                <div key={group} className="dock-available-group">
                  <h4>{group}</h4>
                  {groupItems.map((item) => (
                    <button key={item.id} type="button" className="dock-available-row" disabled={selection.visible.length >= DOCK_MAX_ITEMS} onClick={() => addItem(item.id)}>
                      <span className="dock-selected-icon"><NuqtaIcon name={item.icon} className="w-4 h-4" /></span>
                      <span className="dock-selected-copy">
                        <strong>{item.label}</strong>
                        <small>{item.groupLabel}</small>
                      </span>
                      <NuqtaIcon name={selection.visible.length >= DOCK_MAX_ITEMS ? 'lock' : 'plus'} className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              ))}
              <ToggleControl
                label={isAr ? 'فواصل المجموعات' : 'Group separators'}
                checked={prefs.showSeparators}
                onChange={(showSeparators) => set({ showSeparators })}
              />
            </div>
          </div>
        )}

        {section === 'advanced' && (
          <div className="dock-studio-stack">
            <div className="dock-studio-grid">
              <RangeControl
                label={isAr ? 'المسافة من الحافة' : 'Screen-edge offset'}
                value={prefs.edgeOffset}
                min={0}
                max={80}
                step={1}
                suffix="px"
                onChange={(edgeOffset) => set({ edgeOffset })}
              />
              <RangeControl
                label={isAr ? 'أقصى عرض' : 'Maximum width'}
                value={prefs.maxWidth}
                min={0}
                max={1000}
                step={10}
                suffix="px"
                onChange={(maxWidth) => set({ maxWidth })}
              />
            </div>
            <details className="dock-advanced-details" open>
              <summary>{isAr ? 'معاملات النابض الخام' : 'Raw spring parameters'}</summary>
              <div className="dock-studio-grid">
                <RangeControl label={isAr ? 'الصلابة' : 'Stiffness'} value={prefs.animation.stiffness} min={40} max={400} step={5} suffix="" onChange={(stiffness) => setAnimation({ stiffness, preset: 'custom' })} />
                <RangeControl label={isAr ? 'التخميد' : 'Damping'} value={prefs.animation.damping} min={4} max={60} step={1} suffix="" onChange={(damping) => setAnimation({ damping, preset: 'custom' })} />
                <RangeControl label={isAr ? 'الكتلة' : 'Mass'} value={prefs.animation.mass} min={0.4} max={4} step={0.1} suffix="" onChange={(mass) => setAnimation({ mass, preset: 'custom' })} />
              </div>
            </details>
            <p className="dock-items-hint">
              {isAr
                ? 'النابض مشتق من الصلابة والكتلة والتخميد، مع سرعة الحركة العامة. القيم المتطرفة قد تجعل الحركة أكثر حيوية من المعتاد.'
                : 'The spring is derived from stiffness, mass and damping, with the global speed. Extreme values can make the motion more lively than usual.'}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
