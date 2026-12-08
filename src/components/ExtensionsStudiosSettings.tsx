import React, { useMemo, useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { NuqtaIcon } from './NuqtaIcon';

type View = 'marketplace' | 'installed' | 'builder';
type Category = 'All' | 'Productivity' | 'Wellbeing' | 'Learning' | 'Creative';

const catalog = [
  { id: 'rituals', name: 'Rituals Studio', ar: 'استوديو الطقوس', category: 'Wellbeing' as Category, icon: '☀️', color: 'mint', description: 'Shape thoughtful morning and evening routines around your day.', arDescription: 'صمّم روتينات صباحية ومسائية تناسب إيقاع يومك.', version: 'Preview concept' },
  { id: 'language', name: 'Language Lab', ar: 'مختبر اللغات', category: 'Learning' as Category, icon: '文', color: 'blue', description: 'Build a personal language practice space with sessions and milestones.', arDescription: 'مساحة شخصية للتدرب على اللغات وتتبع مراحل التقدم.', version: 'Preview concept' },
  { id: 'budget', name: 'Money Studio', ar: 'استوديو المال', category: 'Productivity' as Category, icon: '↗', color: 'amber', description: 'Explore spending patterns, budgets, and financial intentions.', arDescription: 'استكشف أنماط الإنفاق والميزانيات والأهداف المالية.', version: 'Preview concept' },
  { id: 'creative', name: 'Creative Projects', ar: 'المشروعات الإبداعية', category: 'Creative' as Category, icon: '✳', color: 'violet', description: 'Turn ideas into creative projects with stages and references.', arDescription: 'حوّل الأفكار إلى مشروعات إبداعية بمراحل ومراجع.', version: 'Preview concept' }
];

const installed = [
  { id: 'quran', name: 'Quran Studio', ar: 'استوديو القرآن', icon: '☾', description: 'Memorization, revision, and recitation progress.', arDescription: 'الحفظ والمراجعة وتتبع التلاوة.', route: 'quran' as const },
  { id: 'reading', name: 'Reading Vault', ar: 'خزانة القراءة', icon: '▤', description: 'Reading sessions, books, and knowledge notes.', arDescription: 'جلسات القراءة والكتب وملاحظات المعرفة.', route: 'reading' as const },
  { id: 'workout', name: 'Home Workout', ar: 'استوديو التمرين', icon: '⌁', description: 'Personal movement sessions and workout logs.', arDescription: 'جلسات الحركة الشخصية وسجل التمارين.', route: 'workout' as const },
  { id: 'drawing', name: 'Creative Art Studio', ar: 'استوديو الرسم', icon: '✳', description: 'A dedicated space for drawing practice.', arDescription: 'مساحة مخصصة لممارسة الرسم.', route: 'drawing' as const }
];

export const ExtensionsStudiosSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const setActiveNavTab = useNuqtaStore((s) => s.setActiveNavTab);
  const [view, setView] = useState<View>('marketplace');
  const [category, setCategory] = useState<Category>('All');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<(typeof catalog)[number] | null>(null);

  const filtered = useMemo(() => catalog.filter((item) => {
    const matchesCategory = category === 'All' || item.category === category;
    const needle = search.trim().toLowerCase();
    const matchesSearch = !needle || `${item.name} ${item.ar} ${item.description} ${item.category}`.toLowerCase().includes(needle);
    return matchesCategory && matchesSearch;
  }), [category, search]);

  const labels: Record<Category, string> = {
    All: isAr ? 'الكل' : 'All',
    Productivity: isAr ? 'الإنتاجية' : 'Productivity',
    Wellbeing: isAr ? 'العافية' : 'Wellbeing',
    Learning: isAr ? 'التعلّم' : 'Learning',
    Creative: isAr ? 'الإبداع' : 'Creative'
  };

  return (
    <section className="panel settings-section extensions-studios" aria-label={isAr ? 'الإضافات والاستوديوهات' : 'Extensions & Studios'}>
      <div className="extensions-head">
        <div>
          <div className="extensions-kicker"><span className="extensions-kicker-dot" /> NUQTA ECOSYSTEM</div>
          <h2>{isAr ? 'الإضافات والاستوديوهات' : 'Extensions & Studios'}</h2>
          <p>{isAr ? 'وسّع مساحة نقطة بأدوات متخصصة، وخصص استوديوهاتك، أو ابنِ مساحة جديدة.' : 'Extend your NUQTA workspace with focused tools, personal studios, and new possibilities.'}</p>
        </div>
        <div className="extensions-count"><strong>{installed.length.toString().padStart(2, '0')}</strong><span>{isAr ? 'استوديوهات مدمجة' : 'Built-in studios'}</span></div>
      </div>

      <div className="extensions-tabs" role="tablist" aria-label={isAr ? 'إدارة الاستوديوهات' : 'Studio management'}>
        {(['marketplace', 'installed', 'builder'] as View[]).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={view === item} className={`extensions-tab ${view === item ? 'active' : ''}`} onClick={() => setView(item)}>
            <NuqtaIcon name={item === 'marketplace' ? 'grid' : item === 'installed' ? 'layers' : 'plusCircle'} className="w-3.5 h-3.5" />
            {item === 'marketplace' ? (isAr ? 'المتجر' : 'Marketplace') : item === 'installed' ? (isAr ? 'المثبتة' : 'Installed') : (isAr ? 'منشئ الاستوديو' : 'Studio Builder')}
          </button>
        ))}
      </div>

      {view === 'marketplace' && <>
        <div className="extensions-market-toolbar">
          <label className="extensions-search"><NuqtaIcon name="search" className="w-4 h-4" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isAr ? 'ابحث في الاستوديوهات...' : 'Search studios...'} aria-label={isAr ? 'ابحث في الاستوديوهات' : 'Search studios'} /></label>
          <span className="extensions-result-count">{filtered.length} {isAr ? 'استوديوهات' : 'studios'}</span>
        </div>
        <div className="extensions-filters" aria-label={isAr ? 'التصنيفات' : 'Categories'}>
          {(Object.keys(labels) as Category[]).map((item) => <button key={item} type="button" className={`extensions-filter ${category === item ? 'active' : ''}`} onClick={() => setCategory(item)}>{labels[item]}</button>)}
        </div>
        <div className="extensions-catalog-grid">
          {filtered.map((item) => <article className="extensions-catalog-card" key={item.id}>
            <div className={`extensions-art ${item.color}`}><span>{item.icon}</span><i /><i /><i /></div>
            <div className="extensions-card-content">
              <div className="extensions-card-meta"><span className="extensions-category-label">{labels[item.category]}</span><span className="extensions-preview-label">{isAr ? 'تصوّر أولي' : 'Concept'}</span></div>
              <h3>{isAr ? item.ar : item.name}</h3>
              <p>{isAr ? item.arDescription : item.description}</p>
              <button className="extensions-preview-btn" type="button" onClick={() => setPreview(item)}>{isAr ? 'معاينة الفكرة' : 'Preview concept'} <NuqtaIcon name="chevronRight" className="w-3.5 h-3.5" /></button>
            </div>
          </article>)}
          {filtered.length === 0 && <div className="extensions-empty"><NuqtaIcon name="search" className="w-5 h-5"/><strong>{isAr ? 'لا توجد نتائج' : 'No studios found'}</strong><span>{isAr ? 'جرّب كلمة بحث أو تصنيفًا آخر.' : 'Try another search or category.'}</span></div>}
        </div>
        <div className="extensions-catalog-note"><NuqtaIcon name="compass" className="w-4 h-4"/><span>{isAr ? 'المتجر في مرحلة التصور: هذه نماذج لاستكشاف اتجاهه البصري، وليست إضافات قابلة للتثبيت بعد.' : 'Marketplace concept preview. These cards explore the direction; installable packages are not available yet.'}</span></div>
      </>}

      {view === 'installed' && <div className="extensions-installed-list">
        <div className="extensions-view-intro"><strong>{isAr ? 'مساحاتك الحالية' : 'Your current spaces'}</strong><span>{isAr ? 'استوديوهات مدمجة في نقطة' : 'Native studios included with NUQTA'}</span></div>
        {installed.map((item) => <article className="extensions-installed-item" key={item.id}><div className="extensions-installed-icon">{item.icon}</div><div className="extensions-installed-copy"><strong>{isAr ? item.ar : item.name}</strong><small>{isAr ? item.arDescription : item.description}</small></div><span className="extensions-native-pill">{isAr ? 'مدمج' : 'Built-in'}</span><button className="btn small subtle" type="button" onClick={() => setActiveNavTab(item.route)}>{isAr ? 'فتح' : 'Open'} <NuqtaIcon name="chevronRight" className="w-3 h-3" /></button></article>)}
      </div>}

      {view === 'builder' && <div className="extensions-builder-preview"><div className="builder-orbit"><span>✳</span><i /><i /><i /></div><div className="builder-copy"><span className="extensions-preview-label">{isAr ? 'قريبًا' : 'ON THE ROADMAP'}</span><h3>{isAr ? 'ابنِ استوديوك الخاص' : 'Build a studio of your own'}</h3><p>{isAr ? 'ابدأ من قالب أو صمّم تجربة مخصصة، وحدد البيانات والأدوات التي يحتاجها استوديوك.' : 'Start from a template or shape a custom experience, with its own data, tools, and workflow.'}</p><button type="button" className="btn subtle" disabled>{isAr ? 'منشئ الاستوديو — قريبًا' : 'Studio Builder · Coming soon'}</button></div></div>}

      {preview && <div className="extensions-preview-panel" role="dialog" aria-label={isAr ? 'معاينة الاستوديو' : 'Studio concept preview'}><div className="extensions-preview-panel-head"><div><span className="extensions-preview-label">{isAr ? 'تصوّر أولي' : 'CONCEPT PREVIEW'}</span><h3>{isAr ? preview.ar : preview.name}</h3></div><button type="button" className="extensions-close" onClick={() => setPreview(null)} aria-label={isAr ? 'إغلاق' : 'Close'}>×</button></div><p>{isAr ? preview.arDescription : preview.description}</p><div className="extensions-preview-foot"><span>{isAr ? 'لا يتوفر التثبيت في هذه المرحلة.' : 'Installation is not available in this preview.'}</span><button type="button" className="btn small primary" onClick={() => setPreview(null)}>{isAr ? 'حسنًا' : 'Got it'}</button></div></div>}
    </section>
  );
};
