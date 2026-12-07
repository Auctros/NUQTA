# فهرس مراجعة نتائج بحث وتحليلタイムلاين (Timeline Reverse Engineering Review)

هذا المجلد يحتوى على نسخ من كل الملفات المتعلقة بنتائج البحث والهندسة العكسية (Reverse Engineering) الخاصة بتنفيذ الـ Timeline، خصوصًا **React Timeline Scheduler** و **Plane Gantt Chart**. جميع الملفات هنا هي **نسخ** (Copies) من الملفات الأصلية؛ الملفات الأصلية لم تُنقل ولم تُعدل ولم تُحذف.

## الهدف
توثيق كل أدلة وتحليلات وتحقيقات الهندسة العكسية التي أُجريت حولタイムلاين، لتسهيل مراجعتها من قبل أي شخص دون الحاجة للعودة إلى المسارات الأصلية المنتشرة.

## TR編號 وترتيب المراجعة المقترح

راجع الملفات بالترتيب التالي للحصول على الصورة الكاملة:

| الترتيب | المسار (نسبةً لهذا المجلد) | نوع الملف | هل يحتوي على نتائج/أدلة هندسة عكسية فعلية؟ | ملخص المحتوى |
|:---:|---|---|---|---|
| 1 | `01-report/productivity-timeline-reverse-engineering.md` | تقرير بحث | **نعم** (الأدلة الرئيسية) | التقرير الرئيسي المحدث الذي يدمج نتائج القراءة المباشرة للكود المصدري (`[SOURCE]`) مع نتائج أدوات REA (`[REA]`). يحتوي علىbefalls، الاستنتاجات، المقارنات، التوصيات، وجدول أدلة REA بمعرفاتها (Evidence IDs). ابدأ من هنا. |
| 2 | `02-rea-method/SKILL.md` | تعليمات مهارة REA | لا (منهجية/تعليمات) | تعليمات مهارة `reverse-engineer-anything` المثبتة، تشرح متى تُستخدم REA وكيف تُتصل بأدوات MCP وما القيود. |
| 3 | `02-rea-method/javascript-applications.md` | دليل REA | لا (منهجية) | دليل REA الخاص بتطبيقات جافاسكربت (analyze_javascript_application، آثار، مقارنات، إعادة استخدام الأدلة). |
| 4 | `02-rea-method/evidence-workflows.md` | دليل REA | لا (منهجية) | دليل REA لصفحات الأدلة، المقارنات، المجهولات، والتحقق (evidence-workflows). |
| 5 | `02-rea-method/connection-and-recovery.md` | دليل REA | لا (منهجية) | دليل REA لاتصال MCP واستعادة الاتصال عند انقطاعه. |
| 6 | `03-analyzed-source/rts/ScheduleComponent.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل، ليست نتيجة) | الملف الرئيسي لـ React Timeline Scheduler: إدارة 상태، DnD، موضع العناصر، وضعية الوقت الحالي، التمرير. |
| 7 | `03-analyzed-source/rts/scheduleHelpers.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | دوال الحساب: `timeToMinutes`، `calculateItemPosition` (الموضع الأفقي %)، `calculateVerticalPosition` (تجنب الاصطدام بالأعداد الرأسية). |
| 8 | `03-analyzed-source/rts/TimelineRow.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | رسم صف المجموعة: الشبكة الزمنية، مؤشر الوقت الحالي، عنصر الإفلات المؤقت (DropPlaceholder)، بطاقات العناصر (ItemCard). |
| 9 | `03-analyzed-source/rts/ItemCard.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | بطاقة العنصر الفردية الموضعية (`absolute left/width/top`). |
| 10 | `03-analyzed-source/rts/TimelineHeader.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | رأس الشريحة الزمنية: ترويسات التواريخ والساعات. |
| 11 | `03-analyzed-source/rts/CurrentTimeIndicator.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | مؤشر الوقت الحالي: خط أحمر عمودي يُرسم حسب النسبة المئوية من النطاق الظاهر. |
| 12 | `03-analyzed-source/rts/types.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | نموذج البيانات: `BaseScheduleItem`، `BaseGroup`، `ScheduleComponentProps`. |
| 13 | `03-analyzed-source/rts/index.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | نقطة التصدير الرئيسية للمكتبة. |
| 14 | `03-analyzed-source/plane/helpers.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: دوال حساب الموضع `getPositionFromDate`، `getItemPositionWidth` (بالأيام، `dayWidth`). |
| 15 | `03-analyzed-source/plane/week-view.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: توليد أسابيع الشريحة الزمنية (`generateWeekChart`). |
| 16 | `03-analyzed-source/plane/month-view.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: توليد أشهر الشريحة الزمنية (`generateMonthChart`). |
| 17 | `03-analyzed-source/plane/quarter-view.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: توليد أرباع السنة (`generateQuarterChart`). |
| 18 | `03-analyzed-source/plane/root.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: جذر الشريحة (`ChartViewRoot`): إدارة العرض الحالي، التمرير إلى التاريخ، التبديل بين العرض الأسبوعي/الشهري/الربعي. |
| 19 | `03-analyzed-source/plane/main-content.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: المحتوى الرئيسي (`GanttChartMainContent`): الحاوية القابلة للتمرير،sidebar، قوالب الكتل. |
| 20 | `03-analyzed-source/plane/use-gantt-resizable.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: خطاف السحب/التغيير بالأطر (`handleBlockDrag`)، Snap إلى `dayWidth`، تحويل البكسلات إلى تواريخ عند الإفلات. |
| 21 | `03-analyzed-source/plane/draggable.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: `ChartDraggable` — 손잡ات التغيير من اليسار/اليمين والنقل. |
| 22 | `03-analyzed-source/plane/base-timeline.store.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: `BaseTimeLineStore` (MobX): `blocksMap`، `updateBlockPosition`، `getUpdatedPositionAfterDrag`. |
| 23 | `03-analyzed-source/plane/issues-timeline.store.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: `IssuesTimeLineStore` — `autorun` يعيد حساب الكتل من القضايا. |
| 24 | `03-analyzed-source/plane/gantt.ts` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane:YPES `IGanttBlock`، `EGanttBlockType`، `TGanttViews`، `ChartDataType`. |
| 25 | `03-analyzed-source/plane/base-gantt-root.tsx` | كود مصدري تم تحليله | لا (موضوع التحليل) | Plane: `BaseGanttRoot` — الربط بين الشريحة والقضايا (`updateIssueDates` إلى الباك إند). |
| 99 | `04-references/` | مراجع خارجية | لا | موضع لتخزين أي مراجع إضافية (مثل روابط المستودعات الأصلية). لا يحتوي على ملفات في الوقت الحالي. |

---

## ملاحظات مهمة حول أدلة REA (Evidence)

1. **أدلة REA محفوظة في الذاكرة (in-memory)** على اتصال MCP، وليست كملفات تقليدية على القرص. المعرفات المرجعية (Evidence IDs) التي تم الحصول عليها من أدوات REA في هذه الجلسة هي:
   - `ev_ee532525a3358435052a2fb29c6701883fb3194498d6e449e9c64015f1d30392` — تحليل react-timeline-scheduler (`analyze_javascript_application`، 70/70 ملف).
   - `ev_cb93022a9cb0d34df96526bd2bcfd9676de31137cf08b85e8dd146a1d42608a7` — قائمة وحدات react-timeline-scheduler (`inspect_analysis_view`، صفحة الوحدات).
   - `ev_87f5c0813138117a022113fd8ce5ff7bfeac8f1696f83416844bf409e203717e` — أثر تتبع الميزة `calculateVerticalPosition` (`trace_application_feature`، نتيجة `no-match` على الرسم البياني الهيكلي فقط — نتيجة سلبية محدودة، ليست دليلاً على الغياب).
   - `ev_d10a7017789a8c4895c5ee53e2020fba0223c1b7c912af54d22d8a2e89df3779` — تحليل Plane gantt-chart (`analyze_javascript_application`، 223/223 ملف).

   هذه المعرفات مسجلة أيضًا في التقرير الرئيسي (`01-report`، القسم §8). لعرض الأدلة مرة أخرى، يُستخدم `inspect_analysis_view` مع `source: { kind: "retained-evidence", evidence_id: "<id>" }` على نفس اتصال MCP.

2. **ملفات المصادر الأصلية** في `03-analyzed-source/` هي نسخ من المستودعات التي تم تحليلها (ليست نتائج أدوات). مساراتها الأصلية:
   - react-timeline-scheduler: `d:\tmp\rea\rts\` (فرع main من GitHub).
   - Plane: `d:\tmp\rea\plane\` (الترميز `3ad2c27f1c52160af396d7dfca207bdbdef37d1b`).

---

## حدود التحقيق (قيود)

- جميع نتائج REA هي **تحليل ثابت للكود المصدري** (static analysis)، ولم يتم تنفيذ حزمة التشغيل (bundle bootstrap)، quindi سلوك وقت التشغيل (React rendering، Reactivity من MobX، DnD من المتصفح) لم يُطالب به كنتائج.
- لم يُطلب تحليل دلالي (`structure-only` فقط)، لذا drawing الرسم البياني للدعوة والتدفق البياني للبيانات يظل ناقصًا/مجهولًا جزئيًا.
- لم تُؤخذ لقطات شاشة أو تسجيلات متصفح؛ ادعاءات Linear/Notion Calendar/TickTick تظل استنتاجات من واجهة المستخدم فقط.
- لم يُدرج أي كود من تطبيق NUQTA، ولم يُجرى أي تعديل على كود NUQTA، ولم يُجرى أي commit أو push.

---

## ملفات المصادر الأصلية (ليست ضمن هذا المجلد)

للمراجعة العميقة، يمكن الرجوع إلى المستودعات الأصلية المنسوخة في:
- `d:\tmp\rea\rts\` — React Timeline Scheduler (المصدر الذي تم قراءة أنواعه ودوال حسابه منه مباشرة).
- `d:\tmp\rea\plane\` — Plane (المصدر الذي تم قراءة شريحته الزمنية ومخازنه منه مباشرة).

---

**تاريخ الإنشاء:** 12/5/2026  
**المُعد:** Cline مع أدوات REA (Reverse Engineering Agent) المرتبطة بجلسة سطر الأوامر (CLI)  
**الحالة:** بحث فقط — لم يتم تنفيذ أي Timeline، ولم يتم تعديل أي كود تطبيق.
