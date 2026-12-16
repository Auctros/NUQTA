import React, { useMemo, useState } from 'react';
import { Button, NuqtaSelect } from './ui';
import { QURAN_SURAHS, getSurahMeta } from '../lib/quranData';
import { AyahRange, QuranPersonalPlan, SurahMemorizationState } from '../types';
import { buildQuranPlan, quranJuzSegments, quranOrdinal, quranStatesFromRanges } from '../lib/quranPlan';
import { WEEK_DAY_ORDER, weekDayLabel } from '../lib/week';

interface Props { isAr: boolean; onStart: (plan: QuranPersonalPlan, memorizedSurahs: SurahMemorizationState[]) => void; }
type Selection = Record<string, AyahRange>;

export const QuranPlanSetup: React.FC<Props> = ({ isAr, onStart }) => {
  const [step, setStep] = useState(0);
  const [selection, setSelection] = useState<Selection>({});
  const [openJuz, setOpenJuz] = useState<number | null>(null);
  const [editingRange, setEditingRange] = useState<string | null>(null);
  const [targetSurahNumber, setTargetSurahNumber] = useState(114);
  const [targetAyahNumber, setTargetAyahNumber] = useState(6);
  const [targetMonths, setTargetMonths] = useState(24);
  const [studyDays, setStudyDays] = useState<number[]>([6, 0, 1, 2, 3, 4]);
  const [minutesPerDay, setMinutesPerDay] = useState(30);
  const [method, setMethod] = useState<QuranPersonalPlan['method']>('ayah_repeat');
  const [teacherSupport, setTeacherSupport] = useState<QuranPersonalPlan['teacherSupport']>('self');
  const isRTL = isAr;
  const daysPerWeek = studyDays.length;
  const memorizedSurahs = useMemo(() => {
    const bySurah: Record<number, AyahRange[]> = {};
    Object.entries(selection).forEach(([key, range]) => {
      if (!range) return;
      const [, surahPart] = key.split(':');
      const surahNumber = Number(surahPart);
      bySurah[surahNumber] = [...(bySurah[surahNumber] || []), range];
    });
    return quranStatesFromRanges(bySurah);
  }, [selection]);
  const plan: QuranPersonalPlan = { targetSurahNumber, targetAyahNumber, targetMonths, daysPerWeek, studyDays, minutesPerDay, method, teacherSupport };
  const result = useMemo(() => buildQuranPlan(plan, memorizedSurahs), [targetSurahNumber, targetAyahNumber, targetMonths, daysPerWeek, minutesPerDay, memorizedSurahs]);
  const selectedAyahs = memorizedSurahs.reduce((sum, surah) => sum + surah.memorizedAyahsCount, 0);
  const selectedParts = new Set(Object.keys(selection).filter((key) => !!selection[key]).map((key) => Number(key.split(':')[0]))).size;
  const goalAlreadyReached = result.remainingAyahs === 0;
  const label = (ar: string, en: string) => isAr ? ar : en;
  const inputClass = 'w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2.5 text-[var(--text-primary)]';
  const surahOptions = QURAN_SURAHS.map((surah) => <option key={surah.number} value={surah.number}>{surah.number}. {isAr ? surah.nameAr : surah.nameEn}</option>);
  const select = (value: string | number, onChange: (value: string) => void, children: React.ReactNode, aria: string) => (
    <NuqtaSelect value={String(value)} onChange={(event) => onChange(event.target.value)} aria-label={aria} className={inputClass}>{children}</NuqtaSelect>
  );
  const stepTitles = isAr ? ['الأجزاء المحفوظة', 'هدفك ووقتك', 'أسلوبك في الحفظ'] : ['Your memorized juz', 'Goal & time', 'Your memorization routine'];
  const choiceCard = <T extends string>(value: T, current: T, onSelect: (value: T) => void, title: string, description: string) => (
    <button type="button" aria-pressed={current === value} onClick={() => onSelect(value)} className="flex w-full min-h-[76px] items-start gap-3 rounded-[var(--r-lg)] border p-4 text-start transition-colors" style={current === value ? { borderColor: 'var(--studio-accent-line)', background: 'var(--studio-accent-soft)' } : { borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}>
      <span aria-hidden="true" className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border" style={{ borderColor: current === value ? 'var(--studio-accent)' : 'var(--border-strong)' }}>{current === value && <span className="h-2 w-2 rounded-full bg-[var(--studio-accent)]" />}</span>
      <span><strong className="block text-sm text-[var(--text-primary)]">{title}</strong><span className="mt-1 block text-xs leading-5 text-[var(--text-secondary)]">{description}</span></span>
    </button>
  );
  const getRange = (juzNumber: number, surahNumber: number) => selection[`${juzNumber}:${surahNumber}`];
  const setFullSegment = (juzNumber: number, surahNumber: number, startAyah: number, endAyah: number) => {
    const key = `${juzNumber}:${surahNumber}`;
    const current = getRange(juzNumber, surahNumber);
    if (current?.start === startAyah && current.end === endAyah) {
      setSelection((state) => { const next = { ...state }; delete next[key]; return next; });
    } else setSelection((state) => ({ ...state, [key]: { start: startAyah, end: endAyah } }));
  };

  return <section className="mx-auto w-full max-w-4xl rounded-[var(--r-xl)] border border-[var(--studio-line)] bg-[var(--surface-raised)] p-5 sm:p-8" dir={isRTL ? 'rtl' : 'ltr'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><span className="studio-eyebrow">{label('تهيئة شخصية · ٣ خطوات', 'PERSONAL SETUP · 3 STEPS')}</span><h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">{stepTitles[step]}</h2></div>
      <span className="text-sm text-[var(--text-tertiary)]">{step + 1} / 3</span>
    </div>
    <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-track)]"><div className="h-full rounded-full bg-[var(--studio-accent)] transition-all" style={{ width: `${((step + 1) / 3) * 100}%` }} /></div>

    {step === 0 && <div className="mt-6 space-y-5">
      <div><p className="text-sm leading-6 text-[var(--text-secondary)]">{label('اختَر الأجزاء التي تحفظها. افتح أي جزء لتحديد السور المحفوظة فيه، أو سجّل نطاق آيات إذا كان حفظك جزءًا من سورة.', 'Select the juz you have memorized. Open a juz to mark its surah portions, or enter an ayah range when your memorization covers only part of a portion.')}</p>
        <p className="mt-1 text-xs text-[var(--text-tertiary)]">{label('اختيارك هنا يسجل مواضع محفوظك الحالية فقط؛ لن نعتبر الجزء كاملًا محفوظًا تلقائيًا.', 'This records only the portions you select. A juz is never counted as fully memorized by default.')}</p></div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">{Array.from({ length: 30 }, (_, i) => i + 1).map((juzNumber) => {
        const segments = quranJuzSegments(juzNumber);
        const markedCount = segments.filter((segment) => !!getRange(juzNumber, segment.surahNumber)).length;
        const wholeJuzSelected = segments.length > 0 && segments.every((segment) => getRange(juzNumber, segment.surahNumber)?.start === segment.startAyah && getRange(juzNumber, segment.surahNumber)?.end === segment.endAyah);
        const isOpen = openJuz === juzNumber;
        return <div key={juzNumber} className="overflow-hidden rounded-[var(--r-md)] border text-center" style={wholeJuzSelected || isOpen ? { borderColor: 'var(--studio-accent-line)', background: 'var(--studio-accent-soft)' } : { borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}><button type="button" aria-pressed={wholeJuzSelected} onClick={() => setSelection((state) => {
          const next = { ...state };
          segments.forEach((segment) => { const key = `${juzNumber}:${segment.surahNumber}`; if (wholeJuzSelected) delete next[key]; else next[key] = { start: segment.startAyah, end: segment.endAyah }; });
          return next;
        })} className="w-full px-2 pt-3 text-[var(--text-primary)]"><span className="block text-sm font-semibold">{label('الجزء', 'Juz')} {juzNumber}</span><span className="mt-1 block text-[10px] text-[var(--text-secondary)]">{wholeJuzSelected ? label('محفوظ كاملًا', 'Fully memorized') : markedCount ? `${markedCount}/${segments.length} ${label('مقاطع', 'portions')}` : label('اضغط لتحديده', 'Tap to mark all')}</span></button><button type="button" aria-expanded={isOpen} onClick={() => setOpenJuz(isOpen ? null : juzNumber)} className="min-h-9 w-full px-2 text-[10px] text-[var(--studio-accent-ink)]">{isOpen ? label('إخفاء التفاصيل', 'Hide details') : label('تحديد السور والآيات', 'Choose surahs & ayahs')}</button></div>;
      })}</div>
      {openJuz !== null && <div className="space-y-3 rounded-[var(--r-lg)] border border-[var(--studio-line)] bg-[var(--surface-inset)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[var(--text-primary)]">{label('مقاطع الجزء', 'Juz portions')} {openJuz}</h3><span className="text-xs text-[var(--text-tertiary)]">{label('حدّد ما أتممت حفظه', 'Mark only what you know')}</span></div>
        {quranJuzSegments(openJuz).map((segment) => {
          const meta = getSurahMeta(segment.surahNumber);
          const key = `${openJuz}:${segment.surahNumber}`;
          const range = getRange(openJuz, segment.surahNumber);
          const full = range?.start === segment.startAyah && range.end === segment.endAyah;
          const isEditing = editingRange === key;
          const startValue = range?.start ?? segment.startAyah;
          const endValue = range?.end ?? Math.min(segment.endAyah, segment.startAyah + Math.max(0, Math.floor((segment.endAyah - segment.startAyah) / 2)));
          return <div key={key} className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0"><strong className="block text-sm text-[var(--text-primary)]">{isAr ? meta.nameAr : meta.nameEn}</strong><span className="mt-1 block text-xs text-[var(--text-secondary)]">{label('الآيات', 'Ayahs')} {segment.startAyah}–{segment.endAyah}</span></div>
              <div className="flex flex-wrap gap-2"><button type="button" aria-pressed={full} onClick={() => setFullSegment(openJuz, segment.surahNumber, segment.startAyah, segment.endAyah)} className="min-h-10 rounded-[var(--r-md)] border px-3 text-xs" style={full ? { borderColor: 'var(--studio-accent-line)', background: 'var(--studio-accent-soft)', color: 'var(--studio-accent-ink)' } : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>{full ? label('✓ المقطع محفوظ', '✓ Portion memorized') : label('حفظت المقطع كاملًا', 'I know this whole portion')}</button><button type="button" aria-expanded={isEditing} onClick={() => setEditingRange(isEditing ? null : key)} className="min-h-10 rounded-[var(--r-md)] border border-[var(--border-subtle)] px-3 text-xs text-[var(--text-secondary)]">{label('تحديد آيات', 'Choose ayahs')}</button></div>
            </div>
            {isEditing && <div className="mt-4 grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2"><label className="space-y-1 text-xs text-[var(--text-secondary)]">{label('من آية', 'From ayah')}<input type="number" min={segment.startAyah} max={segment.endAyah} value={startValue} onChange={(event) => setSelection((state) => { const start = Math.max(segment.startAyah, Math.min(segment.endAyah, Number(event.target.value) || segment.startAyah)); return { ...state, [key]: { start, end: Math.max(start, Math.min(segment.endAyah, endValue)) } }; })} className={inputClass} /></label><label className="space-y-1 text-xs text-[var(--text-secondary)]">{label('إلى آية', 'Through ayah')}<input type="number" min={segment.startAyah} max={segment.endAyah} value={endValue} onChange={(event) => setSelection((state) => { const end = Math.max(segment.startAyah, Math.min(segment.endAyah, Number(event.target.value) || segment.startAyah)); return { ...state, [key]: { start: Math.min(startValue, end), end } }; })} className={inputClass} /></label><p className="sm:col-span-2 text-xs leading-5 text-[var(--text-tertiary)]">{label('سيُحفظ النطاق المحدد ضمن خريطة محفوظك.', 'This range will be added to your memorized map.')}</p></div>}
            {range && <p className="mt-2 text-[11px] text-[var(--studio-accent-ink)]">{label('المحدد:', 'Selected:')} {range.start}–{range.end}</p>}
          </div>;
        })}
      </div>}
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-secondary)]"><span>{selectedParts} {label('أجزاء بها محفوظ', 'juz with selections')}</span><span>{selectedAyahs.toLocaleString()} {label('آية محددة', 'ayahs selected')}</span></div>
    </div>}

    {step === 1 && <div className="mt-6 space-y-5">
      <p className="text-sm leading-6 text-[var(--text-secondary)]">{label('حدد إلى أين تريد أن تصل، والمدة والوقت المتاحين. سيُحسب الورد من الآيات غير المحفوظة التي تسبق هدفك.', 'Set your destination, timeline, and available study time. The daily target counts only ayahs before your goal that are not already marked as memorized.')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm text-[var(--text-secondary)]">{label('الهدف: الوصول إلى', 'Goal: memorize through')}{select(targetSurahNumber, (value) => { setTargetSurahNumber(+value); setTargetAyahNumber(getSurahMeta(+value).totalAyahs); }, surahOptions, label('السورة المستهدفة', 'Target surah'))}</label>
        <label className="space-y-2 text-sm text-[var(--text-secondary)]">{label('آخر آية في الهدف', 'Last ayah in goal')}{select(targetAyahNumber, (value) => setTargetAyahNumber(+value), Array.from({ length: getSurahMeta(targetSurahNumber).totalAyahs }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>), label('الآية المستهدفة', 'Target ayah'))}</label>
        <label className="space-y-2 text-sm text-[var(--text-secondary)]">{label('المدة التي تستهدفها (شهر)', 'Target timeline (months)')}<input className={inputClass} type="number" min={1} max={600} value={targetMonths} onChange={(event) => setTargetMonths(Math.max(1, Number(event.target.value) || 1))} /></label>
        <label className="space-y-2 text-sm text-[var(--text-secondary)]">{label('وقت الحفظ يوميًا (دقيقة)', 'Daily study time (minutes)')}<input className={inputClass} type="number" min={10} max={300} step={5} value={minutesPerDay} onChange={(event) => setMinutesPerDay(Math.max(10, Number(event.target.value) || 10))} /></label>
      </div>
      <div className="space-y-2"><h3 className="text-sm font-medium text-[var(--text-primary)]">{label('أيام الحفظ', 'Study days')}</h3><p className="text-xs text-[var(--text-tertiary)]">{label('الأسبوع يبدأ السبت والجمعة يوم راحة افتراضيًا.', 'The week starts Saturday; Friday is a rest day by default.')}</p><div className="flex flex-wrap gap-2">{WEEK_DAY_ORDER.map((dow) => <button key={dow} type="button" aria-pressed={studyDays.includes(dow)} onClick={() => setStudyDays((current) => current.includes(dow) ? current.length > 1 ? current.filter((day) => day !== dow) : current : [...current, dow])} className="min-h-10 rounded-[var(--r-full)] border px-3 text-xs" style={studyDays.includes(dow) ? { borderColor: 'var(--studio-accent-line)', background: 'var(--studio-accent-soft)', color: 'var(--studio-accent-ink)' } : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>{weekDayLabel(dow, isAr)}</button>)}</div></div>
      {goalAlreadyReached && <p role="alert" className="text-sm text-[var(--state-warning)]">{label('المحفوظ المحدد يصل بالفعل إلى هذا الهدف. اختر هدفًا أبعد أو صحح الأجزاء المحددة.', 'Your selected memorization already reaches this goal. Choose a later goal or revise your selections.')}</p>}
    </div>}

    {step === 2 && <div className="mt-6 space-y-6">
      <p className="text-sm leading-6 text-[var(--text-secondary)]">{label('اختر كل جانب على حدة. هذه تفضيلات للخطة، وتقدر تغيرها لاحقًا من سير جلستك.', 'Choose each part separately. These preferences shape your plan and can be adjusted as you build your routine.')}</p>
      <fieldset className="space-y-3"><legend className="text-sm font-semibold text-[var(--text-primary)]">{label('١. كيف تحب أن تحفظ؟', '1. How do you prefer to memorize?')}</legend>
        {choiceCard('ayah_repeat', method, setMethod, label('آية آية', 'Ayah by ayah'), label('استمع للآية، كررها، ثم سمّعها من الذاكرة قبل الانتقال للي بعدها.', 'Listen to an ayah, repeat it, then recite from memory before moving on.'))}
        {choiceCard('page_chunks', method, setMethod, label('مقاطع قصيرة', 'Short sections'), label('قسّم المقطع إلى أجزاء صغيرة، ثم اربطها معًا حتى يثبت تسلسلها.', 'Break the passage into small sections, then connect them to retain the sequence.'))}
        {choiceCard('listen_repeat', method, setMethod, label('الاستماع ثم التسميع', 'Listen, then recite'), label('استمع للمقطع أكثر من مرة، ثم اختبر نفسك بالتسميع دون نظر.', 'Listen to the passage more than once, then test recall without looking.'))}
      </fieldset>
      <fieldset className="space-y-3"><legend className="text-sm font-semibold text-[var(--text-primary)]">{label('٢. كيف ستراجع صحة التسميع؟', '2. How will you check your recitation?')}</legend>
        {choiceCard('teacher', teacherSupport, setTeacherSupport, label('مع معلّم أو معلّمة', 'With a Quran teacher'), label('يسمع لك ويصحح التلاوة ومخارج الحروف.', 'A teacher listens and helps correct recitation and pronunciation.'))}
        {choiceCard('family', teacherSupport, setTeacherSupport, label('مع شخص أثق به', 'With someone I trust'), label('أحد من الأسرة أو صديق يتابع معك الورد.', 'A family member or trusted partner follows your memorization.'))}
        {choiceCard('self', teacherSupport, setTeacherSupport, label('مراجعة ذاتية', 'Self-review'), label('سمّع من الذاكرة أولًا، ثم افتح المصحف لتراجع مواضع الخطأ.', 'Recite from memory first, then check the mushaf for mistakes.'))}
      </fieldset>
      <div className="rounded-[var(--r-lg)] border border-[var(--studio-line)] bg-[var(--surface-inset)] p-4 sm:p-5"><div className="text-xs font-semibold tracking-wide text-[var(--studio-accent-ink)]">{label('ملخص خطتك المبدئية', 'YOUR PLAN PREVIEW')}</div><div className="mt-4 grid gap-4 sm:grid-cols-3"><div><span className="text-xs text-[var(--text-tertiary)]">{label('الحفظ الجديد', 'New memorization')}</span><strong className="mt-1 block text-lg text-[var(--text-primary)]">{result.dailyTargetAyahs} {label('آيات تقريبًا', 'ayahs approx.')}</strong></div><div><span className="text-xs text-[var(--text-tertiary)]">{label('أيام أسبوعيًا', 'Days each week')}</span><strong className="mt-1 block text-lg text-[var(--text-primary)]">{daysPerWeek} {label('أيام', 'days')}</strong></div><div><span className="text-xs text-[var(--text-tertiary)]">{label('مساحة للمراجعة', 'Revision built in')}</span><strong className="mt-1 block text-lg text-[var(--text-primary)]">{label('قريب + قديم', 'Recent + older')}</strong></div></div>
        <p className="mt-4 text-xs leading-5 text-[var(--text-secondary)]">{result.pace === 'tight' ? label(`التقدير الأولي يحتاج نحو ${result.expectedMinutes} دقيقة في يوم الحفظ، مقابل ${minutesPerDay} دقيقة متاحة. مدّ المدة أو زِد الوقت لتخفيف الوتيرة.`, `The starting estimate needs about ${result.expectedMinutes} minutes on a study day, versus your ${minutesPerDay} minutes. Extend the timeline or add time to ease the pace.`) : label(`التقدير الأولي نحو ${result.expectedMinutes} دقيقة في يوم الحفظ. راجع الحمل بعد أسبوع وعدّله حسب ثبات الحفظ.`, `Starting estimate: about ${result.expectedMinutes} minutes on a study day. Revisit the load after a week and adjust to retention.`)}</p>
      </div>
      <p className="text-xs leading-5 text-[var(--text-tertiary)]">{label('التقدير إرشادي، وليس معيارًا للتجويد أو بديلًا عن توجيه المعلّم. إذا تراجعت جودة التسميع، قلّل الحفظ الجديد وأعطِ المراجعة وقتها.', 'This estimate is a guide, not a tajwid assessment or a substitute for a teacher. If recitation quality slips, reduce new memorization and give revision more time.')}</p>
    </div>}

    <div className="mt-7 flex flex-wrap justify-between gap-3">{step > 0 ? <Button variant="secondary" onClick={() => setStep(step - 1)}>{label('السابق', 'Back')}</Button> : <span />}{step < 2 ? <Button variant="primary" disabled={step === 1 && (goalAlreadyReached || studyDays.length === 0)} onClick={() => setStep(step + 1)}>{label('متابعة', 'Continue')}</Button> : <Button variant="primary" icon="check" onClick={() => onStart(plan, memorizedSurahs)}>{label('إنشاء خطتي والبدء', 'Create my plan')}</Button>}</div>
  </section>;
};
