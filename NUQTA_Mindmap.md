# NUQTA — نucture (مخطط تخطيطي للمشروع بالكامل)

**التاريخ:** 2026-12-09
**المسار:** `D:\Nuqta-AIStudio`
**النوع:** تطبيق PWA Offline-First للإنتاجية الشخصية
**اللغات:** العربية والإنجليزية (RTL مدعوم)  
**الأسبوع:** يبدأ من السبت، الجمعة عطلة أسبوعية

---

## 1. الجذر (ROOT)

```
NUQTA — نظام إنتاجية شخصي (نُقطة)
  ├── النوع: تطبيق ويب تقدمي (PWA) يعمل دون اتصال
  ├── اللغة: العربية والإنجليزية (RTL مدعوم)
  └── الأسبوع: يبدأ من السبت، الجمعة عطلة أسبوعية
```

---

## 2. المستوى الأول — الفروع الرئيسية (LEVEL 1)

### 2.1 البنية الأساسية (Core Architecture)

- **Offline-First**
  - `localStorage` = مصدر الحقيقة (Source of Truth)
  - `IndexedDB` = مرآة للتعافي (Recovery Mirror)
- **المزامنة (Sync)**
  - Sync Server + WebSocket
  - أقسام مزامنة محددة: tasks, habits, goals, projects, focus_sessions, health_metrics, expenses, savings_goals, journal_entries, profile, sunday_reviews, history_audit, courses
- **PWA**
  - Service Worker (precache shell assets فقط)
  - تحديث shell عبر إصدار مضبوط (`CACHE_VERSION`)
- **القواعد الثابتة (Invariants)**
  - 27 قاعدة في `scripts/check-invariants.mjs`
  -禁止 hex colors في `className` — استخدم المتغيرات CSS
  -禁止 `motion` / `framer-motion` — استخدام CSS transitions فقط
  - `SpringCheck` هو المكون الوحيد للعلامات المنجزة

### 2.2 التنقل والشاشة (Navigation & Screens)

- **الشريط الجانبي (Sidebar)**
  - 4 مجموعات قابلة للطي
  - مجموعة رئيسية بدون عنوان (Overview) — دائمًا مرئية
- **الرصيف (Dock)**
  - 3 اختصارات سريعة: Overview, Tasks, Goals
- **التنقل عبر الرابط (URL Routing)**
  - `#/section/view` (مثال: `#/workout/programs`)
  - القسم في الرابط لأنه وجهة قابلة للمشاركة وزر Back/Forward يعمل بشكل طبيعي
  - الاستعلامات والفلاتر لا تذهب للرابط، بل إلى `nuqta.ui.*`
- **لوحة الأوامر (Command Palette)**
  - `Cmd+K` / `Ctrl+K` للتنقل والإجراءات السريعة

### 2.3 البيانات والتخزين (Data & Storage)

- **Zustand Store** (`src/store/nuqtaStore.ts`)
- **localStorage** (مصدر الحقيقة)
- **IndexedDB** (مرآة للتعافي)
- **النسخ الاحتياطي (Backup)**
  - التحقق الكامل قبل أي كتابة
  - تطبيق كل شيء أو لا شيء (all-or-nothing)
  - استعادة مع rollback عند الفشل

### 2.4 الاستوديوهات المتخصصة (Specialized Studios)

| الاستوديو | الوصف | الميزات الرئيسية |
|----------|-------|----------------|
| **القرآن** (Quran Studio) | حفظ القرآن وتتبع التقدم | نطاقات الآي، دمج النطاقات، حساب الآي المميزة |
| **القراءة** (Reading Vault) | خزانة الكتب والقراءة | سجلات جلسات القراءة، استيراد من كتالوج الكتب |
| **اللياقة** (Workout Studio) | التمارين المنزلية | كتالوج التمارين، برامج التمرين، خريطة العضلات |
| **الرسم** (Drawing Studio) | مرسم فني | مشاريع فنية، وسائط فنية متنوعة |
| **المشي** (Walking Studio) | تتبع المشي | تسجيل جلسات المشي |
| **الدورات** (Courses Studio) | قوائم تشغيل يوتيوب كدورات | استيراد من Browser Companion، تقدم محلي لكل فيديو |

### 2.5 الميزات الأساسية (Core Features)

- **المهام (Tasks)**
  - حالات حياة (Task Status Lifecycle): todo, in_progress, completed, deferred, archived, cancelled, skipped
  - تكرار (Recurrence): daily, weekdays, weekly, custom, monthly, interval
  - سلاسل متكررة (Materialized Series): إصدار مهمة واحدة لكل تاريخ استحقاق
- **العادات (Habits)**
  - تقييم الامتثال (Compliance Scoring)
  - جدولة العادات (Habit Schedule)
- **الأهداف (Goals)**
  - نتائج رئيسية (Key Results)
  - مراحل (Milestones)
- **المشاريع (Projects)**
  - مراحل (Phases)
  - خطوات (Steps)
  - ملاحظات وموارد (Notes & Resources)
- **الرؤى (Insights)**
  - محرك الرؤى (Insights Engine)
  - الرسوم البيانية (Charts)
- **الجدول الزمني (Timeline)**
  - Timeline Workspace
  - Commitment Map (خريطة الالتزام)

### 2.6 المكدس التقني (Tech Stack)

| التقنية | الإصدار | الغرض |
|---------|---------|------|
| React | 19.0.1 | واجهة المستخدم |
| Vite | 8.3.0 | أداة البناء والتطوير |
| TypeScript | 7.0.2 | أنواع ثابتة |
| Zustand | 5.0.16 | إدارة الحالة |
| Tailwind CSS | 4.3.3 | تنسيق الأسلوب |
| Vitest | 5.1.0 | اختبارات وحدة |
| better-sqlite3 | 11.0.0 | قاعدة بيانات خادم المزامنة |
| ws | 8.18.0 | WebSocket للمزامنة |

---

## 3. المستوى الثاني — التفاصيل (LEVEL 2)

### 3.1 مجموعات الشريط الجانبي (Sidebar Groups)

#### مساحة العمل (Workspace)
- Overview (نظرة عامة) — لوحة التحكم المؤقتة
- Tasks (المهام)
- Projects (المشاريع)
- Canvas (لوحة الأفكار)
- Goals (الأهداف)
- Focus (التركيز)

#### التخطيط (Planning)
- Calendar (التقويم)
- Timeline (الجدول الزمني)

#### استوديوهات الإتقان (Habit Studios)
- Habits (العادات)
- Quran (حفظ القرآن)
- Reading (استوديو القراءة)
- Workout (اللياقة البدنية)
- Drawing (مرسم الإبداع)
- Walking (استوديو المشي)
- Courses (استوديو الدورات)

#### الحياة والذات (Life & Self)
- Health (الصحة)
- Finance (المال)
- Journal (اليوميات)
- Insights (الرؤى)
- Rewards (المكافآت والاستمرارية)
- Archive (الذاكرة والأرشيف)

### 3.2 مكتبات الكود الأساسية (Core Libraries)

| الملف | الغرض |
|------|------|
| `src/lib/week.ts` | نظام الأسبوع (السبت بداية، الجمعة عطلة) |
| `src/lib/taskStatus.ts` | نموذج حالة المهام |
| `src/lib/recurrence.ts` | محرك التكرار |
| `src/lib/taskRecurrence.ts` | ت matérialization للسلاسل المتكررة |
| `src/lib/habitSchedule.ts` | تقييم العادات وجدولتها |
| `src/lib/insightsEngine.ts` | محرك الرؤى |
| `src/lib/lifeTimeline.ts` | محرك الجدول الزمني |
| `src/lib/commitmentMap.ts` | خريطة الالتزام |
| `src/lib/storage.ts` | محرك التخزين (localStorage + IndexedDB) |
| `src/lib/navigation.ts` | نظام التنقل والمسارات |
| `src/lib/youtubeClient.ts` | عميل يوتيوب (عبر بروكسي same-origin) |
| `src/lib/youtubeLink.ts` | تحليل روابط قوائم التشغيل |
| `src/lib/notificationEngine.ts` | محرك الإشعارات (纯 rules) |
| `src/lib/pwaUpdate.ts` | تحديث PWA |
| `src/lib/themeTransition.ts` | انتقالات السمة (light/dark) |
| `src/lib/timeFormat.ts` | تنسيق الوقت (24h / 12h) |
| `src/lib/dateKey.ts` | مفاتيح التواريخ المحلية (YYYY-MM-DD) |

### 3.3 مكونات واجهة المستخدم (UI Components)

جميع المكونات في `src/components/ui/`:

- **primitives** — العناصر الأساسية
- **layout** — عناصر التخطيط
- **forms** — نماذج الإدخال
- **overlays** — النوافذ المنبثقة (Modal, Sheet, LegacyModal)
- **NuqtaSelect** — اختيار من قائمة (بديل native select)
- **NuqtaPickers** — اختيار التاريخ والوقت
- **NuqtaIcon** — الأيقونات الموحدة (IconName هو الاتحاد الوحيد للأيقونات)
- **SpringCheck** — علامة الإنجاز (الوحيدة المسموح بها)

مكونات إضافية:
- `src/components/studios/StudioKit.tsx` — هيكل الاستوديو المشترك
- `src/components/motion/` — الحركات والانتقالات (MovingHighlight, ContextMenu)
- `src/components/charts/` — الرسوم البيانية (InsightsCharts)
- `src/components/dashboard/` — لوحات التحليل (DashboardAnalyticsSection)

---

## 4. سير العمل (WORKFLOW)

### الخطوة 1: التشغيل الأولي (App Startup)

```
resolveInitialRoute():
  1. رابط صالح في #hash → يفوز دائمًا (رابط عميق / deep link)
  2. آخر قسم تم زيارته (من localStorage: nuqta.ui.lastRoute)
  3. لوحة التحكم (Today) كافتراضي لأول مرة
```

### الخطوة 2: التنقل بين الشاشات (Navigation)

```
navigate(tab) يكتب معًا:
  1. المتجر (Zustand store) — activeNavTab
  2. الرابط (#/section)
  3. علامة التبويب داخل القسم (nuqta.ui.viewTabs)
```

### الخطوة 3: إنشاء محتوى جديد (Creation)

```
CreateMenu (اختصار Q للإنشاء السريع):
  1. اختيار نوع: مهمة، عادة، هدف، مشروع، مصروف، تدوينة
  2. التنقل إلى الشاشة المخصصة للنوع
  3. فتح النموذج في إطار واحد (requestCreate)
```

### الخطوة 4: تخزين البيانات (Data Flow)

```
localStorage (مصدر الحقيقة) → Zustand Store → React UI
      └── IndexedDB مرآة للتعافي عند الحاجة
```

### الخطوة 5: المزامنة (Sync)

```
عند توفر VITE_NUQTA_SYNC_URL:
  1. التقاط التغييرات (change capture)
  2. إخراج إلى outbox
  3. إرسال عبر WebSocket للخادم
  4. استلام التغييرات من أجهزة أخرى
```

### الخطوة 6: الإشعارات (Notifications)

```
محرك الإشعارات纯 (Pure rules):
  1. إزالة التكرار (dedupe) بواسطة dedupeKey
  2. انتهاء الصلاحية (expiresAt) لكل فئة
  3. الإشعارات محلية فقط (لا تتم مزامنتها)
  4. الإرسال عبر المتصفح فقط من إجراء المستخدم (ليس من التicker)
```

---

## 5. قواعد التصميم المهمة (DESIGN RULES)

| القاعدة | الوصف |
|--------|------|
| لا ألوان ثابتة | لا hex colors في `className` — استخدم `--surface-*`, `--text-*`, `--brand-*`, إلخ |
| لا مكتبات حركة | لا `motion` / `framer-motion` — CSS transitions فقط |
| SpringCheck فقط | المكون الوحيد المسموح للعلامات المنجزة |
| Escape يغلق النوافذ | جميع النوافذ المنبثقة تغلق عبر `overlayStack` |
| لا Native Dialogs | لا `window.alert/confirm/prompt` — استخدم `dialogs` من `dialogController` |
| لا Transform على الصفحة | `.page-content` لا يجب أن يحتوي transform/filter/perspective |
| تمرير على html | الشريط يتحرك على `<html>` مع `scrollbar-gutter: stable` |
| الأسبوع من السبت | استخدم `week.ts` فقط — لا `Date.getDay()` في مواقع الاستدعاء |
| تواريخ محلية | استخدم `localDateKey()` لا `toISOString().split()` |

---

## 6. أوامر التطوير (DEVELOPMENT COMMANDS)

```bash
npm run dev       # خادم التطوير على المنفذ 3000
npm run build     # بناء إنتاجي إلى dist/
npm run lint      # فحص الأنواع (tsc --noEmit)
npm run test      # تشغيل الاختبارات (Vitest)
npm run verify    # lint + tests + build + check-invariants (بوابة القبول)
npm run verify:full # verify + اختبارات النهاية إلى النهاية (e2e)
```

---

## 7. هيكل الملفات (FILE STRUCTURE)

```
src/
  App.tsx                 # نقطة الدخول الرئيسية، التنقل، الشريط الجانبي، الرصيف
  main.tsx                # تهيئة React
  index.css               # أنماط عامة، متغيرات CSS، شريط التمرير
  nuqta-theme.css         # لوحة الألوان الداكنة
  components/             # جميع مكونات React
  lib/                    # مكتبات المنطق الخالص
  store/                  # nuqtaStore.ts (Zustand)
  types/                  # تعريفات الأنواع TypeScript

tests/                    # اختبارات Vitest (أكثر من 60 ملف اختبار)
scripts/                  # سكريبتات البناء، المزامنة، التحقق من invariants
public/                   # الأصول الثابتة، Service Worker، أيقونات PWA
browser-companion/        # إضافة المتصفح لاستيراد قوائم تشغيل يوتيوب
```

---

## 8. ملخص سير العمل للمنتج الرقمي

```
المستخدم يفتح التطبيق
      ↓
تحديد المسار الابتدائي (رابط / آخر زيارة / لوحة التحكم)
      ↓
التنقل عبر الشريط الجانبي أو الرصيف أو لوحة الأوامر
      ↓
إنشاء محتوى (مهمة / عادة / هدف / مشروع / إلخ)
      ↓
التخزين الفوري في localStorage
      ↓
المرآة في IndexedDB للتعافي
      ↓
المزامنة عبر الخادم (عند التوفر)
      ↓
عرض الرؤى والتحليلات في شاشة Insights
```

---

> تم إنشاء هذا المخطط تلقائيًا من هيكل مشروع NUQTA الفعلي. جميع المسارات والأسماء مطابقة للكود المصدري.