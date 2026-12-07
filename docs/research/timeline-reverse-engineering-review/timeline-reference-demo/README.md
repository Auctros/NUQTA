# Timeline Reference Demo

نموذج مرجعي عملي ومستقل لنتائج الهندسة العكسية (Reverse Engineering) الخاصة بتطبيقات التايم لاين، تم تنفيذه باستخدام **Vanilla HTML/CSS/JavaScript فقط** بدون أي مكتبات خارجية أو Backend.

## مكان الملف
```
docs/research/timeline-reverse-engineering-review/timeline-reference-demo/
  index.html
  styles.css
  app.js
  README.md
```

## الآليات التي تم تطبيقها

تم تطبيق نموذجين منفصلين مستخلصين من ملفات البحث المجمعة، دون خلط بينهما اعتباطيًا:

### 1. React Timeline Scheduler (النموذج الأساسي — افتراضي عند الفتح)
يدعم وقت بالساعة والدقيقة (`HH:mm`) وهو الأنسب لمتطلبات NUQTA.

| الآلية | التفاصيل | مصدر البحث |
|---|---|---|
| الموضع الأفقي百分比 | `left = (startMinutes / totalMinutes) × 100`، `width = (duration / totalMinutes) × 100` على 1440 دقيقة في اليوم | `03-analyzed-source/rts/scheduleHelpers.ts` (`calculateItemPosition`) |
| الموضع الرأسي (تجنب التصادم) | تعيين جشع للمستوى الأول غير المتداخل لكل يوم؛ `top = level × 56 + 8` px؛ ارتفاع الصف `max(80, (maxLevel+1) × 56)` | `03-analyzed-source/rts/scheduleHelpers.ts` (`calculateVerticalPosition`) |
| اختبار التداخل | `!(itemEnd ≤ existingStart ∥ itemStart ≥ existingEnd)` مع تطويل الليلي بإضافة 1440 | `03-analyzed-source/rts/scheduleHelpers.ts` |
| السحب والإفلات (HTML5 DnD) | `dataTransfer` يحمل معرف العنصر؛ السحب يُنقل العنصر مع الحفاظ على المدة؛ الإفلات يحسب `{groupId, date, time}` من موضع المؤشر | `03-analyzed-source/rts/ScheduleComponent.tsx`، `TimelineRow.tsx` |
| snap إلى فاصل زمني | snap إلى 15 دقيقة في عروض اليوم/الأسبوع عند الإفلات | `03-analyzed-source/rts/TimelineRow.tsx` (`snapToInterval`) |
| الحفاظ على المدة عند الإفلات | يُعاد حساب `endTime = startTime + duration` مع عدم التفاف 24 ساعة (تقييد: يُقصّ عند 23:59) | `03-analyzed-source/rts/ScheduleComponent.tsx` |
| مؤشر الوقت الحالي | خط أحمر عمودي عند النسبة المئوية من النطاق الظاهر؛ يُحدّث كل دقيقة | `03-analyzed-source/rts/CurrentTimeIndicator.tsx` |
| رأس الشريحة | ترويسات تواريخ وأيام مع تمييز اليوم الحالي | `03-analyzed-source/rts/TimelineHeader.tsx` |
| بطاقة العنصر | موضع `absolute` بـ `left/width/top`؛ قابلة للسحب؛ تظهر التسمية الزمنية إذا كانت المدة كافية | `03-analyzed-source/rts/ItemCard.tsx` |
| شبكة الساعات | عمود واحد لكل ساعة لكل يوم (`gridTemplateColumns: 200px repeat(days × 24, 1fr)`) | `03-analyzed-source/rts/TimelineRow.tsx` |
| التنقل | أزرار السابق/التالي/اليوم تنقل النطاق باليوم أو الأسبوع أو الشهر | `01-report` §4.8 |
| بداية الأسبوع قابلة للتحديد | السبت (NUQTA)، الأحد، الاثنين — يُمرّر إلى `startOfWeek` | `01-report` §4.9 (مقارنة مع NUQTA week) |

### 2. Plane Gantt Chart (تجربة منفصلة للمقارنة)
دقة أيام فقط، بدون وقت بالساعة والدقيقة.

| الآلية | التفاصيل | مصدر البحث |
|---|---|---|
| الموضع بالبكسل لكل يوم | `marginLeft = daysDiff(chartStartDate, start_date) × dayWidth`؛ `dayWidth = 60` px (أسبوع) | `03-analyzed-source/plane/helpers.ts` (`getPositionFromDate`) |
| عرض الكتلة | `width = (abs(daysDiff(start, target)) + 1) × dayWidth` | `03-analyzed-source/plane/helpers.ts` (`getItemPositionWidth`) |
| السحب والنقل | التقاط `offsetX` عند الضغط؛ snap إلى `Math.round(mouseX / dayWidth) × dayWidth` (أيام كاملة) | `03-analyzed-source/plane/use-gantt-resizable.ts` |
| تغيير الحجم من اليسار/اليمين | مقابض `LeftResizable`/`RightResizable`؛ الحد الأدنى للعرض `dayWidth` واحد | `03-analyzed-source/plane/draggable.tsx`، `use-gantt-resizable.ts` |
| التحويل مرة أخرى إلى تواريخ | `start_date = getDateFromPosition(marginLeft)`، `target_date = getDateFromPosition(marginLeft + width, −1)` | `03-analyzed-source/plane/helpers.ts`، `use-gantt-resizable.ts` |
| صف واحد لكل مهمة | كل مهمة occupy صفًا خاصًا في الشريط الجانبي؛ لا تكدس رأسيًا | `01-report` §4.6 |
| عروض الأسبوع/الشهر/الربع | توليد أسابيع حول التاريخ الحالي مع توسع يمينًا/يسارًا عند التمرير | `03-analyzed-source/plane/week-view.ts`، `month-view.ts`، `quarter-view.ts` |

## ما تم تنفيذه بالفعل

1. **صفحة واحدة (`index.html`)** تحتوي على نموذجين قابلين للتبديل عبر أزرار التنقل في الأعلى.
2. **نموذج react-timeline-scheduler** يعمل بالكامل مع:
   - بيانات تجريبية مستقلة (مجموعات ومهام بأوقات وتواريخ).
   - عروض يوم/أسبوع/شهر.
   - تحديد بداية الأسبوع (السبت افتراضيًا لـ NUQTA).
   - الموضع الأفقي والرأسي الفعلي حسب الصيغ الموثقة.
   - تجنب التصادم الرأسي بالمستويات الجشعة.
   - السحب والإفلات الحقيقي بين المجموعات والأوقات مع الحفاظ على المدة.
   - مؤشر الوقت الحالي (خط أحمر) يُحدّث كل دقيقة.
   - النقر المزدوج على مساحة فارغة لإنشاء عنصر جديد في ذلك الوقت.
   - تنقل بالأسبوع/اليوم/الشهر وزر "اليوم".
3. **نموذج Plane Gantt** يعمل بالكامل مع:
   - بيانات تجريبية مستقلة (كتل بمواعيد بداية ونهاية).
   - عروض أسبوع/شهر/ربع سنة.
   - السحب لنقل الكتلة (أيام كاملة).
   - تغيير الحجم من الحافة اليسرى أو اليمنى (أيام كاملة).
   - مؤشر اليوم الحالي.
4. **تنسيق RTL** للصفحة ككل مع اتجاه LTR لمناطق التايم لاين (حتى يتدفق الوقت من اليسار لليمين).
5. **شريط تمرير مخصص** موحّد التصميم لا يعيد تدفق التخطيط.

## ما لم يتم تنفيذه، ولماذا

| العنصر | السبب |
|---|---|
| تغيير حجم العناصر في نموذج RTS (resize handles) | غير موجود في كود مصدر react-timeline-scheduler (§4.5 من التقرير: "resize-handle implementation not visible in source"). |
| التخزين الدائم (localStorage/IndexedDB) | النموذج مستقل وموقت؛ لا يوجد Backend؛ البيانات تُعاد عند إعادة تحميل الصفحة. |
| التجسيم الافتراضي (virtualization) للعناصر الكثيرة | غير مطبّق في المصدر الأصلي (§5.5); النموذج التوضيحي يستخدم بيانات محدودة. |
| دعم اللمس (touch) للسحب والإفلات | HTML5 DnD ضعيف على اللمس؛ التقرير يحذّر من ذلك (§12). |
| الت localisation الكامل (التواريخ بالعربية فقط عبر `toLocaleDateString`) | التقرير يذكر خطأ تسميات الأشهر الألمانية في RTS؛ تم استخدام `ar-SA` بشكل بسيط. |
| الربط بمخزن حالة خارجي (Zustand إلخ) | النموذج مستقل عن NUQTA تمامًا؛ لا يوجد أي استيراد من كود NUQTA. |
| نموذج Plane مع الربط بـ Backend | Plane يُرسل التعديلات عبر `issues.updateIssueDates` إلى الباك إند؛ لا يوجد Backend في هذا النموذج التجريبي. |

## طريقة تشغيل الصفحة محليًا

1. افتح مجلد النموذج:
   ```
   D:\Nuqta-AIStudio\docs\research\timeline-reverse-engineering-review\timeline-reference-demo\
   ```
2. افتح ملف `index.html` في أي متصفح حديث (نقر مزدوج، أو عبر "Open with Live Server" في VS Code إن توفّر).
3. لا حاجة لتثبيت dependences أو تشغيل خادم — الصفحة تعمل مباشرة كملف ثابت.
4. جرّب التفاعلات:
   - اسحب بطاقة عنصر في نموذج RTS إلى وقت أو مجموعة مختلفة.
   - انقر مرتين على مساحة فارغة في نموذج RTS لإنشاء عنصر.
   - اسحب كتلة في نموذج Plane أو اسحب حوافها لتغيير مدة الكتلة.
   -بدّل بين النموذجين عبر الأزرار في الأعلى.
   -غيّر نطاق العرض (يوم/أسبوع/شهر) وبداية الأسبوع.

## قيود مهمة

- هذا النموذج **مستقل تمامًا عن NUQTA**: لا يُستورد أي كود أو تصميم أو بيانات من NUQTA، ولا يوجد أي ارتباط تقني بينهما.
- جميع الآليات مستمدة حصرًا من ملفات البحث في `docs/research/timeline-reverse-engineering-review/`؛ لم تُستخدم مصادر خارجية أو تخمينات لسد الفجوات.
- حيث كانت معلومة غير موثقة في البحث (مثل سلوك تغيير الحجم في RTS)، تم توثيقها في جدول "ما لم يتم تنفيذه" أعلاه.

## ملفات البحث المرجعية

- `01-report/productivity-timeline-reverse-engineering.md` — التقرير الرئيسي مع الأدلة والاستنتاجات.
- `03-analyzed-source/rts/` — نسخ من كود مصدر react-timeline-scheduler.
- `03-analyzed-source/plane/` — نسخ من كود مصدر Plane Gantt Chart.
- `INDEX.md` — فهرس المراجعة وترتيب الملفات المقترح.
