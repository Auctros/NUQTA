import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NuqtaStorageEngine } from '../lib/storage';
import { downloadStudioPackage, fetchStudioCatalog } from '../lib/studioMarketplaceClient';
import { useNavigation } from '../lib/useNavigation';
import type { IconName } from './NuqtaIcon';
import { NuqtaIcon } from './NuqtaIcon';
import { dialogs, feedback, SpringCheck } from './ui';
import { BUILT_IN_STUDIOS, NATIVE_STUDIO_IDS } from '../lib/studioRegistry';
import { refreshStudioRegistry } from '../lib/studioRegistryStore';
import { isNavTab } from '../lib/navigation';
import {
  isSemverNewer,
  isDeclarativeStudioPackage,
  isMarketplaceNativeStudio,
  MARKETPLACE_NATIVE_STUDIO_IDS,
  isNuqtaVersionCompatible,
  NUQTA_RUNTIME,
  STUDIO_CATEGORIES,
  type StudioBlock,
  type StudioCatalog,
  type StudioCatalogEntry,
  type StudioCategory,
  type StudioInstallation,
  type StudioPermission,
  type DeclarativeStudioPackage
} from '../../studio-marketplace/shared/schema';

type View = 'marketplace' | 'installed' | 'builder';
type CatalogState = 'loading' | 'ready' | 'cached' | 'offline' | 'not_configured' | 'error';
type BuilderForm = { nameEn: string; nameAr: string; descriptionEn: string; descriptionAr: string; category: StudioCategory; tasks: boolean; notes: boolean };

const EMPTY_FORM: BuilderForm = { nameEn: '', nameAr: '', descriptionEn: '', descriptionAr: '', category: 'productivity', tasks: true, notes: true };
const CATEGORY_NAMES: Record<StudioCategory, { en: string; ar: string }> = {
  productivity: { en: 'Productivity', ar: 'الإنتاجية' },
  wellbeing: { en: 'Wellbeing', ar: 'العافية' },
  learning: { en: 'Learning', ar: 'التعلّم' },
  creative: { en: 'Creative', ar: 'الإبداع' }
};
const PERMISSION_NAMES: Record<StudioPermission, { en: string; ar: string }> = {
  'tasks:read': { en: 'read your NUQTA tasks', ar: 'عرض مهامك في نقطة' },
  'tasks:write': { en: 'add tasks to NUQTA', ar: 'إضافة مهام إلى نقطة' },
  'habits:read': { en: 'read habit summaries', ar: 'عرض ملخصات العادات' },
  'expenses:read': { en: 'read local expense summaries', ar: 'عرض ملخصات المصروفات المحلية' },
  'goals:read': { en: 'read your goals', ar: 'عرض أهدافك' },
  'notes:local': { en: 'save private notes on this device', ar: 'حفظ ملاحظات خاصة على هذا الجهاز' }
};
const localized = (value: { en: string; ar: string }, isAr: boolean) => isAr ? value.ar : value.en;
const categoryLabel = (category: StudioCategory, isAr: boolean) => localized(CATEGORY_NAMES[category], isAr);

export const ExtensionsStudiosSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const { navigate } = useNavigation();
  const [view, setView] = useState<View>('marketplace');
  const [category, setCategory] = useState<StudioCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [catalog, setCatalog] = useState<StudioCatalog | null>(null);
  const [catalogState, setCatalogState] = useState<CatalogState>('loading');
  const [installations, setInstallations] = useState<StudioInstallation[]>(() => NuqtaStorageEngine.getStudioInstallations());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [builder, setBuilder] = useState<BuilderForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const activeInstallations = installations.filter((item) => item.installed !== false);

  const refreshCatalog = useCallback(async () => {
    setCatalogState('loading');
    const result = await fetchStudioCatalog();
    if (result.ok) {
      setCatalog(result.value);
      setCatalogState(result.source === 'cache' ? 'cached' : 'ready');
    } else {
      setCatalogState(result.reason === 'not_configured' ? 'not_configured' : result.reason === 'offline' ? 'offline' : 'error');
    }
  }, []);

  useEffect(() => { void refreshCatalog(); }, [refreshCatalog]);

  const persistInstallations = useCallback((next: StudioInstallation[]) => {
    if (!NuqtaStorageEngine.saveStudioInstallations(next)) {
      feedback.error(isAr ? 'تعذر حفظ الاستوديو محليًا. تحقق من مساحة التخزين.' : 'Could not save this studio locally. Check available storage.');
      return false;
    }
    setInstallations(next);
    refreshStudioRegistry(next);
    return true;
  }, [isAr]);

  const filteredCatalog = useMemo(() => (catalog?.studios ?? []).filter((entry) => {
    const matchesCategory = category === 'all' || category === entry.category;
    const needle = search.trim().toLocaleLowerCase(isAr ? 'ar' : 'en');
    const matchesSearch = !needle || `${entry.name.en} ${entry.name.ar} ${entry.description.en} ${entry.description.ar} ${entry.category}`.toLocaleLowerCase(isAr ? 'ar' : 'en').includes(needle);
    return matchesCategory && matchesSearch;
  }), [catalog, category, search, isAr]);

  const install = useCallback(async (entry: StudioCatalogEntry) => {
    const isNativeManifest = entry.contributionType === 'native';
    if (BUILT_IN_STUDIOS.some((studio) => studio.id === entry.id) ||
        (NATIVE_STUDIO_IDS.includes(entry.id) && !isNativeManifest) ||
        (isNativeManifest && !MARKETPLACE_NATIVE_STUDIO_IDS.includes(entry.id as typeof MARKETPLACE_NATIVE_STUDIO_IDS[number]))) {
      feedback.error(isAr ? 'يتعارض معرّف الحزمة مع استوديو مدمج.' : 'This package ID conflicts with a built-in studio.');
      return;
    }
    const previous = installations.find((item) => item.id === entry.id);
    const replacing = installations.find((item) => item.id === entry.id && item.installed !== false);
    setBusyId(entry.id);
    const result = await downloadStudioPackage(entry);
    setBusyId(null);
    if (!result.ok) {
      feedback.error(result.reason === 'offline' ? (isAr ? 'تعذر الاتصال. تحقق من الإنترنت ثم أعد المحاولة.' : 'Could not connect. Check your internet and try again.') : (isAr ? 'تعذر التحقق من حزمة الاستوديو.' : 'The studio package could not be verified.'));
      return;
    }
    if (result.value.runtime && result.value.runtime !== NUQTA_RUNTIME) {
      feedback.error(isAr ? 'هذا الاستوديو لا يدعم بيئة هذا التطبيق.' : 'This studio does not support this NUQTA runtime.');
      return;
    }
    if (result.value.contributionType === 'native' && !isMarketplaceNativeStudio(result.value)) {
      feedback.error(isAr ? 'لا يمكن لهذا الاستوديو استخدام واجهة مدمجة أخرى.' : 'This studio cannot claim another built-in renderer.');
      return;
    }
    if (!isNuqtaVersionCompatible(result.value.minimumNuqtaVersion)) {
      feedback.error(isAr ? 'يتطلب هذا الاستوديو إصدار نقطة أحدث.' : 'This studio requires a newer NUQTA version.');
      return;
    }
    const permissions = isDeclarativeStudioPackage(result.value) ? result.value.permissions : [];
    const scopeText = permissions.map((permission) => localized(PERMISSION_NAMES[permission], isAr)).join(isAr ? '، ' : ', ');
    const hasSavedNotes = Object.keys(NuqtaStorageEngine.getStudioNotes(entry.id)).length > 0;
    const confirmed = await dialogs.confirm({
      title: replacing ? (isAr ? 'تحديث الاستوديو؟' : 'Update this studio?') : (isAr ? 'تثبيت الاستوديو؟' : 'Install this studio?'),
      description: replacing
        ? (isAr ? `سيُحدّث تعريف الاستوديو مع الاحتفاظ بملاحظاتك المحلية. الصلاحيات المطلوبة: ${scopeText || 'لا توجد صلاحيات'}.` : `The definition will update; your separate local notes will stay. Requested access: ${scopeText || 'none'}.`)
        : isNativeManifest
          ? (isAr ? `سيُثبّت البيان فقط ويستخدم واجهة نقطة المدمجة للاستوديو. لا ينفّذ التطبيق كودًا منزّلًا. ${hasSavedNotes ? 'ستبقى ملاحظاتك المحلية.' : ''}` : `Only the manifest is installed; this studio uses its renderer bundled with NUQTA. No downloaded code executes. ${hasSavedNotes ? 'Your local notes will be restored.' : ''}`)
          : (isAr ? `سيُحفظ الاستوديو على جهازك. لا يرسل التثبيت بياناتك إلى المتجر. الصلاحيات المطلوبة: ${scopeText || 'لا توجد صلاحيات'}.` : `The studio will be saved on this device. Installing does not send your data to the store. Requested access: ${scopeText || 'none'}.`),
      confirmLabel: replacing ? (isAr ? 'تحديث' : 'Update') : (isAr ? 'تثبيت' : 'Install'),
      cancelLabel: isAr ? 'إلغاء' : 'Cancel'
    });
    if (!confirmed) return;
    const next: StudioInstallation = {
      id: result.value.id,
      installedAt: previous?.installedAt ?? new Date().toISOString(),
      source: 'marketplace',
      package: result.value,
      enabled: previous?.enabled ?? true
    };
    const saved = persistInstallations([...installations.filter((item) => item.id !== next.id), next]);
    if (saved) feedback.success(replacing ? (isAr ? 'تم تحديث الاستوديو مع الاحتفاظ بملاحظاتك.' : 'Studio updated; your notes were preserved.') : (isAr ? 'تم تثبيت الاستوديو. يعمل الآن دون اتصال.' : 'Studio installed. It is ready to use offline.'));
  }, [installations, isAr, persistInstallations]);

  const uninstall = useCallback(async (installation: StudioInstallation) => {
    const confirmed = await dialogs.confirm({
      title: isAr ? 'إزالة الاستوديو؟' : 'Remove this studio?',
      description: isAr ? 'ستُحذف بيانات الحزمة من هذا الجهاز. ستبقى ملاحظاتك المحلية والمهام والأهداف التي أنشأتها.' : 'The package record will be removed from this device. Your separate local notes and any NUQTA tasks or goals remain.',
      confirmLabel: isAr ? 'إزالة' : 'Remove', cancelLabel: isAr ? 'إلغاء' : 'Cancel', tone: 'danger'
    });
    if (!confirmed) return;
    const next = installations.filter((item) => item.id !== installation.id);
    if (persistInstallations(next)) {
      feedback.success(isAr ? 'تمت إزالة الحزمة. بياناتك الشخصية محفوظة.' : 'Package removed. Your personal data was kept.');
    }
  }, [installations, isAr, persistInstallations]);

  const setStudioEnabled = (installation: StudioInstallation, enabled: boolean) => {
    const next = installations.map((item) => item.id === installation.id ? { ...item, enabled } : item);
    persistInstallations(next);
  };

  const updateAvailable = useCallback((installation: StudioInstallation) => {
    const latest = catalog?.studios.find((entry) => entry.id === installation.id);
    return latest && isSemverNewer(latest.version, installation.package.version) ? latest : undefined;
  }, [catalog]);

  const beginEdit = (installation: StudioInstallation) => {
    const pkg = installation.package;
    if (!isDeclarativeStudioPackage(pkg)) return;
    setEditingId(pkg.id);
    setBuilder({
      nameEn: pkg.name.en, nameAr: pkg.name.ar, descriptionEn: pkg.description.en, descriptionAr: pkg.description.ar,
      category: pkg.category,
      tasks: pkg.blocks.some((block) => block.type === 'task-list'),
      notes: pkg.blocks.some((block) => block.type === 'personal-note')
    });
    setView('builder');
  };

  const saveCreatedStudio = (event: React.FormEvent) => {
    event.preventDefault();
    if (!builder.nameEn.trim() || !builder.nameAr.trim() || !builder.descriptionEn.trim() || !builder.descriptionAr.trim()) return;
    const previous = activeInstallations.find((item) => item.id === editingId);
    const now = new Date().toISOString();
    const id = editingId ?? `my-${crypto.randomUUID().slice(0, 12).toLowerCase()}`;
    const blocks: StudioBlock[] = [
      { type: 'intro', title: { en: 'Your space', ar: 'مساحتك' }, body: { en: builder.descriptionEn.trim(), ar: builder.descriptionAr.trim() } },
      ...(builder.tasks ? [{ type: 'task-list' as const, title: { en: 'Next actions', ar: 'الخطوات التالية' }, limit: 8 }] : []),
      ...(builder.notes ? [{ type: 'personal-note' as const, id: 'reflection', title: { en: 'Your note', ar: 'ملاحظتك' }, placeholder: { en: 'Write a thought to keep with this studio…', ar: 'اكتب فكرة تريد الاحتفاظ بها في هذا الاستوديو…' } }] : [])
    ];
    if (blocks.length === 1) blocks.push({ type: 'goal-list', title: { en: 'Your goals', ar: 'أهدافك' }, limit: 5 });
    const pkg: DeclarativeStudioPackage = {
      schemaVersion: 1, id, version: previous ? nextPatch(previous.package.version) : '1.0.0',
      name: { en: builder.nameEn.trim(), ar: builder.nameAr.trim() },
      description: { en: builder.descriptionEn.trim(), ar: builder.descriptionAr.trim() }, category: builder.category,
      icon: 'sparkle', permissions: [
        ...(builder.tasks ? ['tasks:read' as const, 'tasks:write' as const] : []),
        ...(!builder.tasks ? ['goals:read' as const] : []),
        ...(builder.notes ? ['notes:local' as const] : [])
      ], blocks
    };
    const installation: StudioInstallation = { id, installedAt: previous?.installedAt ?? now, source: 'created', package: pkg, enabled: previous?.enabled ?? true };
    if (persistInstallations([...installations.filter((item) => item.id !== id), installation])) {
      setView('installed');
      feedback.success(isAr ? (previous ? 'تم حفظ تعديلات استوديوك.' : 'تم إنشاء استوديوك وحفظه على جهازك.') : (previous ? 'Your studio changes are saved.' : 'Your studio is created and saved on this device.'));
    }
  };

  const label = (en: string, ar: string) => isAr ? ar : en;
  const openInstallation = (installation: StudioInstallation) => {
    if (installation.package.contributionType === 'native' && isNavTab(installation.id)) {
      navigate(installation.id);
      return;
    }
    navigate('studio', installation.id);
  };
  const openCatalogEntry = (entry: StudioCatalogEntry) => {
    if (entry.contributionType === 'native' && isNavTab(entry.id)) {
      navigate(entry.id);
      return;
    }
    navigate('studio', entry.id);
  };

  return (
    <section className="panel settings-section extensions-studios" aria-label={label('Extensions & Studios', 'الإضافات والاستوديوهات')}>
      <div className="extensions-head">
        <div>
          <div className="extensions-kicker"><span className="extensions-kicker-dot" /> NUQTA ECOSYSTEM</div>
          <h2>{label('Extensions & Studios', 'الإضافات والاستوديوهات')}</h2>
          <p>{label('Discover installable studios, keep them on this device, and connect their safe building blocks to your NUQTA tasks and goals.', 'اكتشف استوديوهات قابلة للتثبيت، واحتفظ بها على جهازك، واربط وحداتها الآمنة بمهام نقطة وأهدافها.')}</p>
        </div>
        <div className="extensions-count"><strong>{activeInstallations.length.toString().padStart(2, '0')}</strong><span>{label('installed here', 'مثبتة هنا')}</span></div>
      </div>

      <div className="extensions-tabs" role="tablist" aria-label={label('Studio management', 'إدارة الاستوديوهات')}>
        {(['marketplace', 'installed', 'builder'] as View[]).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={view === item} className={`extensions-tab ${view === item ? 'active' : ''}`} onClick={() => setView(item)}>
            <NuqtaIcon name={item === 'marketplace' ? 'grid' : item === 'installed' ? 'layers' : 'plusCircle'} className="w-3.5 h-3.5" />
            {item === 'marketplace' ? label('Marketplace', 'المتجر') : item === 'installed' ? label('My studios', 'استوديوهاتي') : label('Create studio', 'أنشئ استوديوًا')}
          </button>
        ))}
      </div>

      {view === 'marketplace' && <>
        <div className="extensions-market-toolbar">
          <label className="extensions-search"><NuqtaIcon name="search" className="w-4 h-4" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={label('Search studios…', 'ابحث في الاستوديوهات…')} aria-label={label('Search studios', 'ابحث في الاستوديوهات')} /></label>
          <button type="button" className="btn small subtle" disabled={catalogState === 'loading'} onClick={() => void refreshCatalog()}><NuqtaIcon name="repeat" className="w-3.5 h-3.5" /> {label('Refresh', 'تحديث')}</button>
          <span className="extensions-result-count">{filteredCatalog.length} {label('studios', 'استوديوهات')}</span>
        </div>
        <div className="extensions-filters" aria-label={label('Categories', 'التصنيفات')}>
          <button type="button" className={`extensions-filter ${category === 'all' ? 'active' : ''}`} onClick={() => setCategory('all')}>{label('All', 'الكل')}</button>
          {STUDIO_CATEGORIES.map((item) => <button key={item} type="button" className={`extensions-filter ${category === item ? 'active' : ''}`} onClick={() => setCategory(item)}>{categoryLabel(item, isAr)}</button>)}
        </div>
        {catalogState !== 'ready' && <div className="studio-store-state" role="status">
          <NuqtaIcon name={catalogState === 'loading' ? 'hourglass' : catalogState === 'offline' || catalogState === 'cached' ? 'repeat' : 'compass'} className="w-4 h-4" />
          <div><strong>{catalogState === 'loading' ? label('Loading the studio catalog…', 'جارٍ تحميل كتالوج الاستوديوهات…') : catalogState === 'cached' ? label('Showing the last saved studio catalog.', 'يعرض آخر كتالوج للاستوديوهات تم حفظه.') : catalogState === 'not_configured' ? label('The store endpoint is not connected yet.', 'لم يتم ربط عنوان المتجر بعد.') : catalogState === 'offline' ? label('The store is unavailable while offline.', 'المتجر غير متاح دون اتصال.') : label('The store response could not be verified.', 'تعذر التحقق من استجابة المتجر.')}</strong>
            {catalogState === 'not_configured' && <span>{label('Installed studios still work offline. Configure VITE_STUDIO_MARKETPLACE_URL after deploying the Cloudflare Worker.', 'الاستوديوهات المثبتة تعمل دون اتصال. اضبط VITE_STUDIO_MARKETPLACE_URL بعد نشر Cloudflare Worker.')}</span>}
          </div>
        </div>}
        <div className="extensions-catalog-grid">
          {filteredCatalog.map((entry) => {
            const existing = activeInstallations.find((item) => item.id === entry.id);
            const newer = existing ? updateAvailable(existing) : undefined;
            return <article className="extensions-catalog-card" key={entry.id}>
              <div className="extensions-art studio-art"><span><NuqtaIcon name={entry.icon as IconName} className="w-5 h-5" /></span><i /><i /><i /></div>
              <div className="extensions-card-content">
                <div className="extensions-card-meta"><span className="extensions-category-label">{categoryLabel(entry.category, isAr)}</span><span className="extensions-preview-label">{existing ? newer ? label(`Update ${newer.version}`, `تحديث ${newer.version}`) : label('Installed', 'مثبّت') : `v${entry.version}`}</span></div>
                <h3>{localized(entry.name, isAr)}</h3><p>{localized(entry.description, isAr)}</p>
                <div className="studio-card-actions">
                  {existing && !newer ? <button className="extensions-preview-btn" type="button" disabled={existing.enabled === false} onClick={() => openCatalogEntry(entry)}>{label('Open studio', 'افتح الاستوديو')} <NuqtaIcon name="chevronRight" className="w-3.5 h-3.5" /></button> : <button className="extensions-preview-btn" type="button" disabled={busyId === entry.id || (catalogState !== 'ready' && catalogState !== 'cached')} onClick={() => void install(entry)}>{busyId === entry.id ? label('Downloading…', 'جارٍ التنزيل…') : existing ? label('Update', 'تحديث') : label('Install', 'تثبيت')} <NuqtaIcon name="arrow" className="w-3.5 h-3.5" /></button>}
                </div>
              </div>
            </article>;
          })}
          {(catalogState === 'ready' || catalogState === 'cached') && filteredCatalog.length === 0 && <div className="extensions-empty"><NuqtaIcon name="search" className="w-5 h-5"/><strong>{label('No studios found', 'لا توجد استوديوهات')}</strong><span>{label('Try another search or category.', 'جرّب كلمة بحث أو تصنيفًا آخر.')}</span></div>}
        </div>
        <div className="extensions-catalog-note"><NuqtaIcon name="lock" className="w-4 h-4"/><span>{label('Marketplace packages are data only. Declarative blocks use the safe runtime; native manifests can only select an allowlisted renderer already bundled with NUQTA.', 'حزم المتجر بيانات فقط. تستخدم الوحدات التعريفية بيئة آمنة؛ ولا تختار البيانات الأصلية إلا واجهة مدمجة ومسموحًا بها مسبقًا في نقطة.')}</span></div>
      </>}

      {view === 'installed' && <div className="extensions-installed-list">
          <div className="extensions-view-intro"><strong>{label('Your spaces', 'مساحاتك')}</strong><span>{label('Installed packages stay on this device.', 'تبقى الحزم المثبتة على هذا الجهاز.')}</span></div>
          {activeInstallations.map((installation) => {
            const newer = updateAvailable(installation);
            const enabled = installation.enabled !== false;
            return <article className="extensions-installed-item" key={installation.id}>
              <span className="extensions-installed-icon"><NuqtaIcon name={installation.package.icon as IconName} className="w-4 h-4" /></span>
              <div className="extensions-installed-copy"><strong>{localized(installation.package.name, isAr)}</strong><small>{localized(installation.package.description, isAr)}</small></div>
              <span className="extensions-native-pill">{!enabled ? label('Disabled', 'معطّل') : newer ? label('Update ' + newer.version, 'تحديث ' + newer.version) : 'v' + installation.package.version}</span>
              <button className="btn small subtle" type="button" disabled={!enabled} onClick={() => openInstallation(installation)}>{label('Open', 'افتح')}</button>
              <button className="btn small subtle" type="button" onClick={() => setStudioEnabled(installation, !enabled)} aria-label={enabled ? label('Disable studio', 'تعطيل الاستوديو') : label('Enable studio', 'تفعيل الاستوديو')}>{label(enabled ? 'Disable' : 'Enable', enabled ? 'تعطيل' : 'تفعيل')}</button>
              {installation.source === 'created' && <button className="btn small subtle" type="button" onClick={() => beginEdit(installation)} aria-label={label('Edit studio', 'تعديل الاستوديو')}><NuqtaIcon name="edit" className="w-3.5 h-3.5" /></button>}
              {newer && <button className="btn small primary" type="button" disabled={busyId === installation.id} onClick={() => void install(newer)}>{label('Update', 'تحديث')}</button>}
              <button className="btn small subtle" type="button" onClick={() => void uninstall(installation)} aria-label={label('Remove studio', 'إزالة الاستوديو')}><NuqtaIcon name="trash" className="w-3.5 h-3.5" /></button>
            </article>;
          })}
          <div className="extensions-view-intro"><strong>{label('Included with NUQTA', 'مضمنة في نقطة')}</strong><span>{label('These studios are available without downloading a package.', 'هذه الاستوديوهات متاحة دون تنزيل حزمة.')}</span></div>
          {BUILT_IN_STUDIOS.map((studio) => <article className="extensions-installed-item" key={studio.id}>
            <span className="extensions-installed-icon"><NuqtaIcon name={studio.icon} className="w-4 h-4" /></span>
            <div className="extensions-installed-copy"><strong>{localized(studio.name, isAr)}</strong><small>{localized(studio.description, isAr)}</small></div>
            <span className="extensions-native-pill">{label('Built-in', 'مدمج')}</span>
            <button className="btn small subtle" type="button" onClick={() => { if (isNavTab(studio.id)) navigate(studio.id); }}>{label('Open', 'افتح')}</button>
          </article>)}
          {activeInstallations.length === 0 && <div className="extensions-empty"><NuqtaIcon name="layers" className="w-5 h-5"/><strong>{label('No added studios yet', 'لم تضف استوديوهات بعد')}</strong><span>{label('Install a package or create a studio to see it here.', 'ثبّت حزمة أو أنشئ استوديوًا ليظهر هنا.')}</span></div>}
      </div>}

      {view === 'builder' && <form className="studio-builder" onSubmit={saveCreatedStudio}>
        <div className="studio-builder-intro"><span className="studio-runtime-icon"><NuqtaIcon name="sparkle" className="w-5 h-5" /></span><div><h3>{editingId ? label('Edit your studio', 'عدّل استوديوك') : label('Create a personal studio', 'أنشئ استوديوك الشخصي')}</h3><p>{label('Choose what it contains. It stays on this device and uses only the NUQTA data you select.', 'اختر مكوناته. يظل على هذا الجهاز ولا يستخدم إلا بيانات نقطة التي تختارها.')}</p></div></div>
        <div className="studio-builder-grid">
          <label className="studio-field-label">{label('Name (English)', 'الاسم بالإنجليزية')}<input required maxLength={72} value={builder.nameEn} onChange={(event) => setBuilder({ ...builder, nameEn: event.target.value })} /></label>
          <label className="studio-field-label">{label('Name (Arabic)', 'الاسم بالعربية')}<input required maxLength={72} dir="auto" value={builder.nameAr} onChange={(event) => setBuilder({ ...builder, nameAr: event.target.value })} /></label>
          <label className="studio-field-label">{label('Description (English)', 'الوصف بالإنجليزية')}<textarea required maxLength={220} value={builder.descriptionEn} onChange={(event) => setBuilder({ ...builder, descriptionEn: event.target.value })} /></label>
          <label className="studio-field-label">{label('Description (Arabic)', 'الوصف بالعربية')}<textarea required maxLength={220} dir="auto" value={builder.descriptionAr} onChange={(event) => setBuilder({ ...builder, descriptionAr: event.target.value })} /></label>
        </div>
        <div className="studio-builder-options"><strong>{label('Choose building blocks', 'اختر مكونات الاستوديو')}</strong><SpringCheck label={label('Show my NUQTA tasks and let me add tasks', 'عرض مهامي في نقطة والسماح بإضافة مهام')} checked={builder.tasks} onChange={(tasksEnabled) => setBuilder({ ...builder, tasks: tasksEnabled })} ariaLabel={label('Include task list', 'تضمين قائمة المهام')} size="sm" /><SpringCheck label={label('Keep a private note with this studio', 'الاحتفاظ بملاحظة خاصة مع الاستوديو')} checked={builder.notes} onChange={(notesEnabled) => setBuilder({ ...builder, notes: notesEnabled })} ariaLabel={label('Include local note', 'تضمين ملاحظة محلية')} size="sm" /></div>
        <div className="studio-builder-categories"><strong>{label('Category', 'التصنيف')}</strong><div>{STUDIO_CATEGORIES.map((item) => <button key={item} type="button" className={`extensions-filter ${builder.category === item ? 'active' : ''}`} onClick={() => setBuilder({ ...builder, category: item })}>{categoryLabel(item, isAr)}</button>)}</div></div>
        <div className="studio-builder-actions"><button type="button" className="btn subtle" onClick={() => { setView('installed'); setEditingId(null); }}>{label('Cancel', 'إلغاء')}</button><button type="submit" className="btn primary"><NuqtaIcon name="save" className="w-4 h-4" />{label('Save studio on this device', 'احفظ الاستوديو على هذا الجهاز')}</button></div>
      </form>}
    </section>
  );
};

function nextPatch(version: string): string {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}
