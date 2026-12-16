import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NuqtaStorageEngine } from '../lib/storage';
import { downloadStudioPackage, fetchStudioCatalog } from '../lib/studioMarketplaceClient';
import { useNavigation } from '../lib/useNavigation';
import { isTaskDone, isTaskPending } from '../lib/taskStatus';
import { useCompletionHold } from '../lib/useCompletionHold';
import { localDateKey } from '../lib/dateKey';
import { useNuqtaStore } from '../store/nuqtaStore';
import type { Task } from '../types';
import type { IconName } from './NuqtaIcon';
import { NuqtaIcon } from './NuqtaIcon';
import { dialogs, feedback, SpringCheck } from './ui';
import {
  isSemverNewer,
  isNuqtaVersionCompatible,
  NUQTA_RUNTIME,
  STUDIO_CATEGORIES,
  type StudioBlock,
  type StudioCatalog,
  type StudioCatalogEntry,
  type StudioCategory,
  type StudioInstallation,
  type StudioPackage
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
const PERMISSION_NAMES: Record<StudioPackage['permissions'][number], { en: string; ar: string }> = {
  'tasks:read': { en: 'read your NUQTA tasks', ar: 'عرض مهامك في نقطة' },
  'tasks:write': { en: 'add tasks to NUQTA', ar: 'إضافة مهام إلى نقطة' },
  'habits:read': { en: 'read habit summaries', ar: 'عرض ملخصات العادات' },
  'expenses:read': { en: 'read local expense summaries', ar: 'عرض ملخصات المصروفات المحلية' },
  'goals:read': { en: 'read your goals', ar: 'عرض أهدافك' },
  'notes:local': { en: 'save private notes on this device', ar: 'حفظ ملاحظات خاصة على هذا الجهاز' }
};
const NATIVE_STUDIOS: Array<{ id: string; name: string; ar: string; icon: IconName; description: string; arDescription: string; route: 'quran' | 'reading' | 'workout' | 'drawing' }> = [
  { id: 'quran', name: 'Quran Studio', ar: 'استوديو القرآن', icon: 'mosque', description: 'Memorization, revision, and recitation progress.', arDescription: 'الحفظ والمراجعة وتتبع التلاوة.', route: 'quran' },
  { id: 'reading', name: 'Reading Vault', ar: 'خزانة القراءة', icon: 'book-open', description: 'Reading sessions, books, and knowledge notes.', arDescription: 'جلسات القراءة والكتب وملاحظات المعرفة.', route: 'reading' },
  { id: 'workout', name: 'Home Workout', ar: 'استوديو التمرين', icon: 'dumbbell', description: 'Movement sessions and workout logs.', arDescription: 'جلسات الحركة وسجل التمارين.', route: 'workout' },
  { id: 'drawing', name: 'Creative Art Studio', ar: 'استوديو الرسم', icon: 'brush', description: 'A dedicated space for drawing practice.', arDescription: 'مساحة مخصصة لممارسة الرسم.', route: 'drawing' }
];

const localized = (value: { en: string; ar: string }, isAr: boolean) => isAr ? value.ar : value.en;
const categoryLabel = (category: StudioCategory, isAr: boolean) => localized(CATEGORY_NAMES[category], isAr);

const StudioTaskBlock: React.FC<{ title: string; tasks: Task[]; limit: number; isAr: boolean; onToggle: (id: string) => void; onAdd?: (event: React.FormEvent) => void; value: string; onValueChange: (value: string) => void }> = ({ title, tasks, limit, isAr, onToggle, onAdd, value, onValueChange }) => {
  const pending = tasks.filter(isTaskPending).slice(0, limit);
  const { rows, hold, isExiting } = useCompletionHold(pending, tasks, 620);
  return <section className="studio-block">
    <div className="studio-block-head"><h4>{title}</h4><span>{pending.length}</span></div>
    {rows.length ? <div className="studio-task-list">{rows.map((task) => <div className={`studio-task-row${isExiting(task.id) ? ' task-row-exiting' : ''}`} key={task.id}><SpringCheck checked={isTaskDone(task)} onChange={() => { if (!isTaskDone(task)) hold(task.id, pending.findIndex((item) => item.id === task.id)); onToggle(task.id); }} label={task.title} ariaLabel={isAr ? `إتمام: ${task.title}` : `Complete: ${task.title}`} size="sm" /></div>)}</div> : <p className="studio-muted">{isAr ? 'لا توجد مهام معلقة. أضف خطوة تالية صغيرة.' : 'Nothing pending here. Add one small next step.'}</p>}
    {onAdd && <form className="studio-task-form" onSubmit={onAdd}><input value={value} onChange={(event) => onValueChange(event.target.value)} aria-label={isAr ? 'مهمة جديدة' : 'New task'} placeholder={isAr ? 'أضف مهمة إلى نقطة…' : 'Add a task to NUQTA…'} /><button className="btn small primary" type="submit" disabled={!value.trim()}><NuqtaIcon name="plus" className="w-3.5 h-3.5" /> {isAr ? 'أضف' : 'Add'}</button></form>}
  </section>;
};

export const ExtensionsStudiosSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const { navigate } = useNavigation();
  const tasks = useNuqtaStore((state) => state.tasks);
  const habits = useNuqtaStore((state) => state.habits);
  const expenses = useNuqtaStore((state) => state.expenses);
  const goals = useNuqtaStore((state) => state.goals);
  const createTask = useNuqtaStore((state) => state.createTask);
  const toggleTaskStatus = useNuqtaStore((state) => state.toggleTaskStatus);
  const [view, setView] = useState<View>('marketplace');
  const [category, setCategory] = useState<StudioCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [catalog, setCatalog] = useState<StudioCatalog | null>(null);
  const [catalogState, setCatalogState] = useState<CatalogState>('loading');
  const [installations, setInstallations] = useState<StudioInstallation[]>(() => NuqtaStorageEngine.getStudioInstallations());
  const [activeStudioId, setActiveStudioId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [builder, setBuilder] = useState<BuilderForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [taskDraft, setTaskDraft] = useState('');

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
    return true;
  }, [isAr]);

  const filteredCatalog = useMemo(() => (catalog?.studios ?? []).filter((entry) => {
    const matchesCategory = category === 'all' || category === entry.category;
    const needle = search.trim().toLocaleLowerCase(isAr ? 'ar' : 'en');
    const matchesSearch = !needle || `${entry.name.en} ${entry.name.ar} ${entry.description.en} ${entry.description.ar} ${entry.category}`.toLocaleLowerCase(isAr ? 'ar' : 'en').includes(needle);
    return matchesCategory && matchesSearch;
  }), [catalog, category, search, isAr]);

  const install = useCallback(async (entry: StudioCatalogEntry) => {
    const replacing = installations.find((item) => item.id === entry.id);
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
    if (!isNuqtaVersionCompatible(result.value.minimumNuqtaVersion)) {
      feedback.error(isAr ? 'يتطلب هذا الاستوديو إصدار نقطة أحدث.' : 'This studio requires a newer NUQTA version.');
      return;
    }
    const scopeText = result.value.permissions.map((permission) => localized(PERMISSION_NAMES[permission], isAr)).join(isAr ? '، ' : ', ');
    const confirmed = await dialogs.confirm({
      title: replacing ? (isAr ? 'تحديث الاستوديو؟' : 'Update this studio?') : (isAr ? 'تثبيت الاستوديو؟' : 'Install this studio?'),
      description: replacing
        ? (isAr ? `سيُحدّث تعريف الاستوديو مع الاحتفاظ بملاحظاتك. الصلاحيات المطلوبة: ${scopeText || 'لا توجد صلاحيات'}.` : `The definition will update and your notes will stay. Requested access: ${scopeText || 'none'}.`)
        : (isAr ? `سيُحفظ الاستوديو على جهازك. لا يرسل التثبيت بياناتك إلى المتجر. الصلاحيات المطلوبة: ${scopeText || 'لا توجد صلاحيات'}.` : `The studio will be saved on this device. Installing does not send your data to the store. Requested access: ${scopeText || 'none'}.`),
      confirmLabel: replacing ? (isAr ? 'تحديث' : 'Update') : (isAr ? 'تثبيت' : 'Install'),
      cancelLabel: isAr ? 'إلغاء' : 'Cancel'
    });
    if (!confirmed) return;
    const next: StudioInstallation = {
      id: result.value.id,
      installedAt: replacing?.installedAt ?? new Date().toISOString(),
      source: 'marketplace',
      package: result.value,
      notes: replacing?.notes ?? {}
    };
    const saved = persistInstallations([...installations.filter((item) => item.id !== next.id), next]);
    if (saved) feedback.success(replacing ? (isAr ? 'تم تحديث الاستوديو مع الاحتفاظ بملاحظاتك.' : 'Studio updated; your notes were preserved.') : (isAr ? 'تم تثبيت الاستوديو. يعمل الآن دون اتصال.' : 'Studio installed. It is ready to use offline.'));
  }, [installations, isAr, persistInstallations]);

  const uninstall = useCallback(async (installation: StudioInstallation) => {
    const confirmed = await dialogs.confirm({
      title: isAr ? 'إزالة الاستوديو؟' : 'Remove this studio?',
      description: isAr ? 'ستُحذف الحزمة وملاحظاتها المحلية. هذا لا يحذف المهام أو الأهداف التي أنشأتها من الاستوديو.' : 'The package and its local notes will be removed. Tasks and goals created from it will remain.',
      confirmLabel: isAr ? 'إزالة' : 'Remove', cancelLabel: isAr ? 'إلغاء' : 'Cancel', tone: 'danger'
    });
    if (!confirmed) return;
    if (persistInstallations(installations.filter((item) => item.id !== installation.id))) {
      setActiveStudioId(null);
      feedback.success(isAr ? 'تمت إزالة الاستوديو.' : 'Studio removed.');
    }
  }, [installations, isAr, persistInstallations]);

  const updateAvailable = useCallback((installation: StudioInstallation) => {
    const latest = catalog?.studios.find((entry) => entry.id === installation.id);
    return latest && isSemverNewer(latest.version, installation.package.version) ? latest : undefined;
  }, [catalog]);

  const beginEdit = (installation: StudioInstallation) => {
    const pkg = installation.package;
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
    const previous = installations.find((item) => item.id === editingId);
    const now = new Date().toISOString();
    const id = editingId ?? `my-${crypto.randomUUID().slice(0, 12).toLowerCase()}`;
    const blocks: StudioBlock[] = [
      { type: 'intro', title: { en: 'Your space', ar: 'مساحتك' }, body: { en: builder.descriptionEn.trim(), ar: builder.descriptionAr.trim() } },
      ...(builder.tasks ? [{ type: 'task-list' as const, title: { en: 'Next actions', ar: 'الخطوات التالية' }, limit: 8 }] : []),
      ...(builder.notes ? [{ type: 'personal-note' as const, id: 'reflection', title: { en: 'Your note', ar: 'ملاحظتك' }, placeholder: { en: 'Write a thought to keep with this studio…', ar: 'اكتب فكرة تريد الاحتفاظ بها في هذا الاستوديو…' } }] : [])
    ];
    if (blocks.length === 1) blocks.push({ type: 'goal-list', title: { en: 'Your goals', ar: 'أهدافك' }, limit: 5 });
    const pkg: StudioPackage = {
      schemaVersion: 1, id, version: previous ? nextPatch(previous.package.version) : '1.0.0',
      name: { en: builder.nameEn.trim(), ar: builder.nameAr.trim() },
      description: { en: builder.descriptionEn.trim(), ar: builder.descriptionAr.trim() }, category: builder.category,
      icon: 'sparkle', permissions: [
        ...(builder.tasks ? ['tasks:read' as const, 'tasks:write' as const] : []),
        ...(!builder.tasks ? ['goals:read' as const] : []),
        ...(builder.notes ? ['notes:local' as const] : [])
      ], blocks
    };
    const installation: StudioInstallation = { id, installedAt: previous?.installedAt ?? now, source: 'created', package: pkg, notes: previous?.notes ?? {} };
    if (persistInstallations([...installations.filter((item) => item.id !== id), installation])) {
      setView('installed'); setActiveStudioId(id);
      feedback.success(isAr ? (previous ? 'تم حفظ تعديلات استوديوك.' : 'تم إنشاء استوديوك وحفظه على جهازك.') : (previous ? 'Your studio changes are saved.' : 'Your studio is created and saved on this device.'));
    }
  };

  const saveNote = (studioId: string, noteId: string, value: string) => {
    const next = installations.map((item) => item.id === studioId ? { ...item, notes: { ...item.notes, [noteId]: value } } : item);
    persistInstallations(next);
  };

  const submitStudioTask = (event: React.FormEvent, installation: StudioInstallation) => {
    event.preventDefault();
    const title = taskDraft.trim();
    if (!title || !installation.package.permissions.includes('tasks:write')) return;
    createTask({ title, notes: `${isAr ? 'أُنشئت من الاستوديو:' : 'Created from studio:'} ${localized(installation.package.name, isAr)}`, tags: [`studio:${installation.id}`] });
    setTaskDraft('');
    feedback.success(isAr ? 'أُضيفت المهمة إلى قائمة مهامك.' : 'Added to your NUQTA tasks.');
  };

  const activeStudio = installations.find((item) => item.id === activeStudioId) ?? null;
  const label = (en: string, ar: string) => isAr ? ar : en;

  return (
    <section className="panel settings-section extensions-studios" aria-label={label('Extensions & Studios', 'الإضافات والاستوديوهات')}>
      <div className="extensions-head">
        <div>
          <div className="extensions-kicker"><span className="extensions-kicker-dot" /> NUQTA ECOSYSTEM</div>
          <h2>{label('Extensions & Studios', 'الإضافات والاستوديوهات')}</h2>
          <p>{label('Discover installable studios, keep them on this device, and connect their safe building blocks to your NUQTA tasks and goals.', 'اكتشف استوديوهات قابلة للتثبيت، واحتفظ بها على جهازك، واربط وحداتها الآمنة بمهام نقطة وأهدافها.')}</p>
        </div>
        <div className="extensions-count"><strong>{installations.length.toString().padStart(2, '0')}</strong><span>{label('installed here', 'مثبتة هنا')}</span></div>
      </div>

      <div className="extensions-tabs" role="tablist" aria-label={label('Studio management', 'إدارة الاستوديوهات')}>
        {(['marketplace', 'installed', 'builder'] as View[]).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={view === item} className={`extensions-tab ${view === item ? 'active' : ''}`} onClick={() => { setView(item); setActiveStudioId(null); }}>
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
            const existing = installations.find((item) => item.id === entry.id);
            const newer = existing ? updateAvailable(existing) : undefined;
            return <article className="extensions-catalog-card" key={entry.id}>
              <div className="extensions-art studio-art"><span><NuqtaIcon name={entry.icon as IconName} className="w-5 h-5" /></span><i /><i /><i /></div>
              <div className="extensions-card-content">
                <div className="extensions-card-meta"><span className="extensions-category-label">{categoryLabel(entry.category, isAr)}</span><span className="extensions-preview-label">{existing ? newer ? label(`Update ${newer.version}`, `تحديث ${newer.version}`) : label('Installed', 'مثبّت') : `v${entry.version}`}</span></div>
                <h3>{localized(entry.name, isAr)}</h3><p>{localized(entry.description, isAr)}</p>
                <div className="studio-card-actions">
                  {existing && !newer ? <button className="extensions-preview-btn" type="button" onClick={() => { setView('installed'); setActiveStudioId(existing.id); }}>{label('Open studio', 'افتح الاستوديو')} <NuqtaIcon name="chevronRight" className="w-3.5 h-3.5" /></button> : <button className="extensions-preview-btn" type="button" disabled={busyId === entry.id || (catalogState !== 'ready' && catalogState !== 'cached')} onClick={() => void install(entry)}>{busyId === entry.id ? label('Downloading…', 'جارٍ التنزيل…') : existing ? label('Update', 'تحديث') : label('Install', 'تثبيت')} <NuqtaIcon name="arrow" className="w-3.5 h-3.5" /></button>}
                </div>
              </div>
            </article>;
          })}
          {(catalogState === 'ready' || catalogState === 'cached') && filteredCatalog.length === 0 && <div className="extensions-empty"><NuqtaIcon name="search" className="w-5 h-5"/><strong>{label('No studios found', 'لا توجد استوديوهات')}</strong><span>{label('Try another search or category.', 'جرّب كلمة بحث أو تصنيفًا آخر.')}</span></div>}
        </div>
        <div className="extensions-catalog-note"><NuqtaIcon name="lock" className="w-4 h-4"/><span>{label('Packages contain declarative blocks only; the app never executes downloaded code. Your NUQTA data stays on this device.', 'الحزم وحدات تعريفية فقط؛ لا يشغّل التطبيق كودًا منزّلًا. تظل بياناتك في نقطة على هذا الجهاز.')}</span></div>
      </>}

      {view === 'installed' && <>
        {activeStudio ? <div className="studio-runtime">
          <div className="studio-runtime-head"><button type="button" className="btn small subtle" onClick={() => setActiveStudioId(null)}><NuqtaIcon name="chevronLeft" className="w-3.5 h-3.5" /> {label('My studios', 'استوديوهاتي')}</button><span className="extensions-native-pill">{label('Works offline', 'يعمل دون اتصال')}</span></div>
          <div className="studio-runtime-title"><span className="studio-runtime-icon"><NuqtaIcon name={activeStudio.package.icon as IconName} className="w-5 h-5" /></span><div><span className="extensions-category-label">{categoryLabel(activeStudio.package.category, isAr)} · v{activeStudio.package.version}</span><h3>{localized(activeStudio.package.name, isAr)}</h3><p>{localized(activeStudio.package.description, isAr)}</p></div></div>
          <div className="studio-runtime-blocks">{activeStudio.package.blocks.map((block, index) => {
            if (block.type === 'intro') return <section className="studio-block" key={`${block.type}-${index}`}><h4>{localized(block.title, isAr)}</h4><p>{localized(block.body, isAr)}</p></section>;
            if (block.type === 'task-list') return activeStudio.package.permissions.includes('tasks:read')
              ? <StudioTaskBlock key={`${block.type}-${index}`} title={localized(block.title, isAr)} tasks={tasks} limit={block.limit ?? 8} isAr={isAr} onToggle={toggleTaskStatus} onAdd={activeStudio.package.permissions.includes('tasks:write') ? (event) => submitStudioTask(event, activeStudio) : undefined} value={taskDraft} onValueChange={setTaskDraft} />
              : <section className="studio-block" key={`${block.type}-${index}`}><h4>{localized(block.title, isAr)}</h4><p className="studio-muted">{label('Task access was not granted.', 'لم تُمنح صلاحية المهام.')}</p></section>;
            if (block.type === 'habit-summary') return <section className="studio-block" key={`${block.type}-${index}`}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{habits.length}</span></div>{activeStudio.package.permissions.includes('habits:read') ? <p className="studio-muted">{label(`${habits.filter((habit) => habit.completedDates.includes(localDateKey())).length} habits completed today`, `${habits.filter((habit) => habit.completedDates.includes(localDateKey())).length} عادات مكتملة اليوم`)}</p> : <p className="studio-muted">{label('Habit access was not granted.', 'لم تُمنح صلاحية العادات.')}</p>}</section>;
            if (block.type === 'expense-summary') {
              const monthKey = localDateKey().slice(0, 7);
              const monthExpenses = expenses.filter((expense) => expense.date.startsWith(monthKey));
              const outgoing = monthExpenses.filter((expense) => expense.type === 'expense').reduce((sum, expense) => sum + expense.amount, 0);
              const incoming = monthExpenses.filter((expense) => expense.type === 'income').reduce((sum, expense) => sum + expense.amount, 0);
              const amountLabel = (amount: number) => new Intl.NumberFormat(isAr ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 }).format(amount);
              return <section className="studio-block" key={`${block.type}-${index}`}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{monthExpenses.length}</span></div>{activeStudio.package.permissions.includes('expenses:read') ? <div className="studio-finance-summary"><div><span>{label('Spent this month', 'مصروفات هذا الشهر')}</span><strong>{amountLabel(outgoing)}</strong></div><div><span>{label('Income this month', 'دخل هذا الشهر')}</span><strong>{amountLabel(incoming)}</strong></div></div> : <p className="studio-muted">{label('Expense access was not granted.', 'لم تُمنح صلاحية المصروفات.')}</p>}</section>;
            }
            if (block.type === 'goal-list') return <section className="studio-block" key={`${block.type}-${index}`}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{goals.filter((goal) => goal.status === 'active').length}</span></div>{activeStudio.package.permissions.includes('goals:read') ? goals.filter((goal) => goal.status === 'active').slice(0, block.limit ?? 5).map((goal) => <p className="studio-goal-row" key={goal.id}><NuqtaIcon name="target" className="w-3.5 h-3.5" />{goal.title}</p>) : <p className="studio-muted">{label('Goal access was not granted.', 'لم تُمنح صلاحية الأهداف.')}</p>}</section>;
            return <section className="studio-block" key={`${block.type}-${index}`}><label className="studio-field-label" htmlFor={`studio-note-${activeStudio.id}-${block.id}`}>{localized(block.title, isAr)}</label><textarea id={`studio-note-${activeStudio.id}-${block.id}`} defaultValue={activeStudio.notes[block.id] ?? ''} placeholder={localized(block.placeholder, isAr)} onBlur={(event) => saveNote(activeStudio.id, block.id, event.currentTarget.value)} /></section>;
          })}</div>
          <p className="studio-local-note"><NuqtaIcon name="lock" className="w-3.5 h-3.5" />{label('Tasks you complete are updated in your NUQTA task list. Studio notes are stored locally with the installation.', 'المهام التي تنجزها تتحدث في قائمة نقطة. تُحفظ ملاحظات الاستوديو محليًا مع تثبيته.')}</p>
        </div> : <div className="extensions-installed-list">
          <div className="extensions-view-intro"><strong>{label('Your spaces', 'مساحاتك')}</strong><span>{label('Installed packages are cached on this device. Built-in studios remain part of NUQTA.', 'الحزم المثبتة محفوظة على هذا الجهاز. الاستوديوهات الأساسية جزء من نقطة.')}</span></div>
          {installations.map((installation) => {
            const newer = updateAvailable(installation);
            return <article className="extensions-installed-item" key={installation.id}><span className="extensions-installed-icon"><NuqtaIcon name={installation.package.icon as IconName} className="w-4 h-4" /></span><div className="extensions-installed-copy"><strong>{localized(installation.package.name, isAr)}</strong><small>{localized(installation.package.description, isAr)}</small></div><span className="extensions-native-pill">{newer ? label(`Update ${newer.version}`, `تحديث ${newer.version}`) : installation.source === 'created' ? label('Created here', 'من إنشائك') : `v${installation.package.version}`}</span><button className="btn small subtle" type="button" onClick={() => setActiveStudioId(installation.id)}>{label('Open', 'افتح')} <NuqtaIcon name="chevronRight" className="w-3 h-3" /></button>{installation.source === 'created' && <button className="btn small subtle" type="button" onClick={() => beginEdit(installation)} aria-label={label('Edit studio', 'تعديل الاستوديو')}><NuqtaIcon name="edit" className="w-3.5 h-3.5" /></button>}{newer && <button className="btn small primary" type="button" disabled={busyId === installation.id} onClick={() => void install(newer)}>{label('Update', 'تحديث')}</button>}<button className="btn small subtle" type="button" onClick={() => void uninstall(installation)} aria-label={label('Remove studio', 'إزالة الاستوديو')}><NuqtaIcon name="trash" className="w-3.5 h-3.5" /></button></article>;
          })}
          <div className="extensions-view-intro"><strong>{label('Included with NUQTA', 'مضمنة في نقطة')}</strong><span>{label('These studios are available without downloading a package.', 'هذه الاستوديوهات متاحة دون تنزيل حزمة.')}</span></div>
          {NATIVE_STUDIOS.map((studio) => <article className="extensions-installed-item" key={studio.id}><span className="extensions-installed-icon"><NuqtaIcon name={studio.icon} className="w-4 h-4" /></span><div className="extensions-installed-copy"><strong>{label(studio.name, studio.ar)}</strong><small>{label(studio.description, studio.arDescription)}</small></div><span className="extensions-native-pill">{label('Built-in', 'مدمج')}</span><button className="btn small subtle" type="button" onClick={() => navigate(studio.route)}>{label('Open', 'افتح')} <NuqtaIcon name="chevronRight" className="w-3 h-3" /></button></article>)}
          {installations.length === 0 && <div className="extensions-empty"><NuqtaIcon name="layers" className="w-5 h-5"/><strong>{label('No added studios yet', 'لم تضف استوديوهات بعد')}</strong><span>{label('Install a package or create a studio to see it here.', 'ثبّت حزمة أو أنشئ استوديوًا ليظهر هنا.')}</span></div>}
        </div>}
      </>}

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
