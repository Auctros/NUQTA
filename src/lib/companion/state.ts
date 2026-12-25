import type { IconName } from '../../components/NuqtaIcon';
import type { NavTab } from '../navigation';

/* ============================================================
   NUQTA — companion state machine
   ------------------------------------------------------------
   Pure vocabulary and derivation for the activity companion. No
   React, no storage, no timers: the component supplies the clock
   and the session signal, so every transition can be tested as a
   plain function.

   The companion never owns focus-session state. `FocusView`
   publishes a `FocusSignal` (src/lib/companion/session.ts) and
   this module only interprets it.
   ============================================================ */

/** A tiny gesture the companion can perform on demand. */
export type CompanionReaction = 'hop' | 'look' | 'stretch' | 'cheer' | 'yawn' | 'sip';

export type CompanionActivity =
  | 'idle'
  | 'preparing'
  | 'studying'
  | 'working'
  | 'reading'
  | 'creating'
  | 'exercising'
  | 'resting'
  | 'paused'
  | 'completed';

/** The five activities a person can choose by hand when a session has no task. */
export const SELECTABLE_COMPANION_ACTIVITIES: readonly CompanionActivity[] = [
  'studying',
  'working',
  'reading',
  'creating',
  'exercising'
] as const;

export type FocusMode = 'focus' | 'shortBreak' | 'longBreak';

export interface CompanionTask {
  title: string;
  tags?: string[];
}

/** The slice of a focus session the companion needs. Published, never mutated. */
export interface FocusSignal {
  active: boolean;
  mode: FocusMode;
  running: boolean;
  remaining: number;
  total: number;
  task: CompanionTask | null;
  completedAt: number | null;
}

export const EMPTY_FOCUS_SIGNAL: FocusSignal = Object.freeze({
  active: false,
  mode: 'focus',
  running: false,
  remaining: 0,
  total: 0,
  task: null,
  completedAt: null
});

/** How long a finished session keeps the celebration on screen. */
export const COMPANION_COMPLETION_MS = 9000;
/** The "getting ready" beat before a fresh session settles into its activity. */
export const COMPANION_PREPARE_MS = 1500;
/** Resuming is not a fresh start, so the ready beat is shorter. */
export const COMPANION_RESUME_MS = 700;
/** A click reaction. */
export const COMPANION_REACTION_MS = 1200;
/** Rotating a message must be slower than reading it. */
export const COMPANION_MESSAGE_MS = 24000;

const LABELS: Record<CompanionActivity, { en: string; ar: string }> = {
  idle: { en: 'Here with you', ar: 'معاك' },
  preparing: { en: 'Getting ready', ar: 'بيتجهز' },
  studying: { en: 'Studying', ar: 'مذاكرة' },
  working: { en: 'Working', ar: 'شغل' },
  reading: { en: 'Reading', ar: 'قراءة' },
  creating: { en: 'Creating', ar: 'إبداع' },
  exercising: { en: 'Moving', ar: 'حركة' },
  resting: { en: 'Resting', ar: 'استراحة' },
  paused: { en: 'Paused', ar: 'متوقف' },
  completed: { en: 'Done', ar: 'خلصنا' }
};

const ICONS: Record<CompanionActivity, IconName> = {
  idle: 'sparkle',
  preparing: 'sparkle',
  studying: 'book-open',
  working: 'briefcase',
  reading: 'book',
  creating: 'brush',
  exercising: 'dumbbell',
  resting: 'coffee',
  paused: 'pause',
  completed: 'check'
};

const MESSAGES: Record<CompanionActivity, { en: string[]; ar: string[] }> = {
  idle: {
    en: ["I'll be right here.", 'Nothing due right now.', 'Just keeping you company.'],
    ar: ['أنا هنا لو احتجتني.', 'مفيش حاجة مستعجلة دلوقتي.', 'بس بديك صحبة.']
  },
  preparing: {
    en: ['Ready when you are.', 'Take a breath, then we start.', 'I have my little desk ready.'],
    ar: ['جاهز لما تبدأ.', 'خد نفس، وبعدين نبدأ.', 'مكتبي الصغير جاهز.']
  },
  studying: {
    en: ["I'm studying too.", 'One page at a time.', "Let's go over it together."],
    ar: ['أنا براجع معاك.', 'صفحة واحدة في المرة.', 'يلا نراجع سوا.']
  },
  working: {
    en: ["Let's make some progress.", 'Small steps count.', "I'm on it with you."],
    ar: ['يلا نخلص حاجة صغيرة.', 'الخطوات الصغيرة بتحسب.', 'أنا شغال معاك.']
  },
  reading: {
    en: ["I'm reading my own little book.", 'A quiet page or two.', "Let's read for a bit."],
    ar: ['أنا بقرأ كتابي الصغير.', 'صفحة هادية ولا اتنين.', 'يلا نقرأ شوية.']
  },
  creating: {
    en: ["I'm sketching too.", 'A little progress is still progress.', 'Making something small.'],
    ar: ['أنا برسم معاك.', 'أي تقدم بسيط بيفرق.', 'بعمل حاجة صغيرة.']
  },
  exercising: {
    en: ['Moving counts.', 'Nice and steady.', 'A little movement goes a long way.'],
    ar: ['الحركة بتحسب.', 'بهدوء وانتظام.', 'شوية حركة بتفرق.']
  },
  resting: {
    en: ['A little break?', 'Rest is part of the work.', "I'll relax here with you."],
    ar: ['استراحة صغيرة؟', 'الراحة جزء من الشغل.', 'أنا مرتاح هنا معاك.']
  },
  paused: {
    en: ['Take your time.', 'We can pick it up again.', "I'll be here when you're ready."],
    ar: ['خد وقتك.', 'نكمل لما تكون جاهز.', 'أنا هنا لما ترجع.']
  },
  completed: {
    en: ['We did it!', 'That was a good session.', 'Nice work — take a breath.'],
    ar: ['خلصنا! شغل جميل.', 'كانت جلسة حلوة.', 'شغل جميل — خد نفس.']
  }
};

const ROUTE_ACTIVITY: Partial<Record<NavTab, CompanionActivity>> = {
  quran: 'studying',
  reading: 'reading',
  courses: 'reading',
  workout: 'exercising',
  walking: 'exercising',
  drawing: 'creating',
  canvas: 'creating',
  journal: 'creating',
  projects: 'working',
  focus: 'preparing'
};

export function companionLabel(activity: CompanionActivity, isAr: boolean): string {
  return LABELS[activity][isAr ? 'ar' : 'en'];
}

export function companionIcon(activity: CompanionActivity): IconName {
  return ICONS[activity];
}

export function companionMessage(activity: CompanionActivity, isAr: boolean, index: number): string {
  const pool = MESSAGES[activity][isAr ? 'ar' : 'en'];
  const safe = ((index % pool.length) + pool.length) % pool.length;
  return pool[safe];
}

/** A click should answer the activity, not always perform the same hop. */
const REACTIONS: Record<CompanionActivity, { en: string[]; ar: string[] }> = {
  idle: {
    en: ['Hi!', 'Tiny high five.', "I'm here.", 'Good to see you.'],
    ar: ['أهلاً!', 'كفّ صغير.', 'أنا هنا.', 'نورت.']
  },
  preparing: {
    en: ['Ready?', 'One breath first.'],
    ar: ['جاهز؟', 'نفس واحد الأول.']
  },
  studying: {
    en: ['Taking a tiny note.', 'Back to the page.'],
    ar: ['بكتب ملاحظة صغيرة.', 'راجع للصفحة.']
  },
  working: {
    en: ['Tiny thinking break.', 'Back to the keyboard.'],
    ar: ['وقفة تفكير صغيرة.', 'راجع للكيبورد.']
  },
  reading: {
    en: ['Peeking over the page.', 'A lovely line.'],
    ar: ['ببص فوق الصفحة.', 'سطر حلو.']
  },
  creating: {
    en: ['A little idea.', 'Back to the sketch.'],
    ar: ['فكرة صغيرة.', 'راجع للرسمة.']
  },
  exercising: {
    en: ['One more!', 'That felt good.'],
    ar: ['كمان واحدة!', 'حسيت حلو.']
  },
  resting: {
    en: ['Little yawn.', 'Resting my eyes.'],
    ar: ['تثاؤب صغير.', 'برتاح شوية.']
  },
  paused: {
    en: ['Sip of tea?', 'No rush.'],
    ar: ['رشفة شاي؟', 'مفيش استعجال.']
  },
  completed: {
    en: ['We did it!', 'Tiny celebration.'],
    ar: ['خلصنا!', 'احتفال صغير.']
  }
};

const REACTION_GESTURE: Record<CompanionActivity, CompanionReaction> = {
  idle: 'hop',
  preparing: 'stretch',
  studying: 'look',
  working: 'look',
  reading: 'look',
  creating: 'look',
  exercising: 'cheer',
  resting: 'yawn',
  paused: 'sip',
  completed: 'cheer'
};

/** The gesture that belongs to the current activity. */
export function companionReactionFor(activity: CompanionActivity): CompanionReaction {
  return REACTION_GESTURE[activity];
}

export function companionReactionMessage(
  activity: CompanionActivity,
  isAr: boolean,
  index: number
): string {
  const pool = REACTIONS[activity][isAr ? 'ar' : 'en'];
  const safe = ((index % pool.length) + pool.length) % pool.length;
  return pool[safe];
}

/** The activity a section implies when no focus session is running. */
export function routeActivityFor(nav: NavTab): CompanionActivity | null {
  return ROUTE_ACTIVITY[nav] ?? null;
}

/* ------------------------------------------------------------
   Activity classification
   ------------------------------------------------------------
   Structured tags win over the title, because they are an
   explicit statement about the work. The title is the fallback
   the app shipped with, widened and made bilingual.

   Arabic is matched by token stem, not substring: "كتابة"
   (writing) must not match the book keyword "كتاب". The longest
   matching keyword wins, so the more specific word decides.
   ------------------------------------------------------------ */

const TAG_ACTIVITY: Record<string, CompanionActivity> = {
  study: 'studying',
  studying: 'studying',
  learning: 'studying',
  learn: 'studying',
  quran: 'studying',
  revision: 'studying',
  revise: 'studying',
  exam: 'studying',
  course: 'studying',
  lecture: 'studying',
  homework: 'studying',
  reading: 'reading',
  read: 'reading',
  book: 'reading',
  books: 'reading',
  article: 'reading',
  novel: 'reading',
  creative: 'creating',
  creating: 'creating',
  drawing: 'creating',
  draw: 'creating',
  design: 'creating',
  writing: 'creating',
  write: 'creating',
  art: 'creating',
  health: 'exercising',
  fitness: 'exercising',
  workout: 'exercising',
  exercise: 'exercising',
  walk: 'exercising',
  walking: 'exercising',
  run: 'exercising',
  running: 'exercising',
  gym: 'exercising',
  yoga: 'exercising',
  stretch: 'exercising',
  mobility: 'exercising',
  deepwork: 'working',
  'deep-work': 'working',
  work: 'working',
  code: 'working',
  coding: 'working',
  engineering: 'working',
  project: 'working',
  admin: 'working',
  finance: 'working',
  report: 'working',
  meeting: 'working'
};

interface KeywordGroup {
  activity: CompanionActivity;
  words: string[];
}

/** Ordered only to break equal-length ties: the first group wins. */
const TITLE_KEYWORDS: KeywordGroup[] = [
  {
    activity: 'studying',
    words: [
      'quran', 'memorize', 'memorise', 'memorization', 'memorisation', 'recite', 'recitation',
      'revision', 'revise', 'study', 'studying', 'learn', 'learning', 'course', 'lecture',
      'exam', 'homework', 'lesson',
      'قرآن', 'قران', 'حفظ', 'مذاكره', 'مذاكرة', 'مراجعه', 'مراجعة', 'درس', 'دروس',
      'امتحان', 'محاضره', 'محاضرة', 'واجب', 'تعلم', 'دوره', 'دورة'
    ]
  },
  {
    activity: 'reading',
    words: [
      'read', 'reading', 'book', 'books', 'chapter', 'article', 'novel', 'library',
      'قراءه', 'قراءة', 'كتاب', 'كتب', 'فصل', 'مقال', 'روايه', 'رواية', 'مكتبه', 'مكتبة'
    ]
  },
  {
    activity: 'creating',
    words: [
      'draw', 'drawing', 'sketch', 'painting', 'paint', 'design', 'write', 'writing',
      'compose', 'composing', 'edit', 'editing', 'creative', 'art', 'artwork',
      'رسم', 'رسمه', 'رسمة', 'تصميم', 'كتابه', 'كتابة', 'ابداع', 'إبداع', 'فن', 'لوحه', 'لوحة'
    ]
  },
  {
    activity: 'exercising',
    words: [
      'workout', 'exercise', 'gym', 'run', 'running', 'walk', 'walking', 'yoga', 'stretch',
      'fitness', 'training', 'cardio', 'تمرين', 'تمارين', 'رياضه', 'رياضة', 'مشي', 'جري',
      'جيم', 'يوغا', 'تمدد', 'لياقه', 'لياقة'
    ]
  },
  {
    activity: 'working',
    words: [
      'work', 'working', 'code', 'coding', 'develop', 'development', 'project', 'email',
      'report', 'meeting', 'bug', 'sprint', 'deploy', 'ship', 'shipping', 'review',
      'عمل', 'شغل', 'برمجه', 'برمجة', 'مشروع', 'تقرير', 'اجتماع', 'تطوير', 'كود', 'مراجعه كود'
    ]
  }
];

const ARABIC_PREFIXES = ['ال', 'وال', 'بال', 'كال', 'فال', 'لل', 'و', 'ب', 'ك', 'ف', 'ل'];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const isArabic = (value: string) => /[\u0600-\u06FF]/.test(value);

/**
 * Every plausible stem for an Arabic token. The token itself always stays a
 * candidate: stripping a one-letter prefix from "كتاب" must not destroy the
 * word that actually matched.
 */
function arabicStems(token: string): string[] {
  const stems = [token];
  for (const prefix of ARABIC_PREFIXES) {
    if (token.length > prefix.length + 1 && token.startsWith(prefix)) {
      stems.push(token.slice(prefix.length));
    }
  }
  return stems;
}

/**
 * Score a keyword against the normalised text.
 * English matches whole words; Arabic matches a token stem so the
 * definite article ("الكتاب") still resolves to "كتاب".
 */
function keywordScore(text: string, keyword: string): number {
  if (isArabic(keyword)) {
    const tokens = text.split(' ');
    for (const token of tokens) {
      for (const stem of arabicStems(token)) {
        if (stem === keyword || stem.startsWith(keyword)) return keyword.length;
      }
    }
    return 0;
  }
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`).test(text) ? keyword.length : 0;
}

/**
 * Resolve the activity a task implies, or `null` when nothing is known.
 * Tags are checked first; the title only decides when the tags are silent.
 */
export function classifyTaskActivity(task: CompanionTask | null | undefined): CompanionActivity | null {
  if (!task) return null;
  for (const rawTag of task.tags ?? []) {
    const tag = normalizeText(rawTag);
    if (!tag) continue;
    if (tag.startsWith('activity ')) {
      const named = tag.slice('activity '.length).trim() as CompanionActivity;
      if (SELECTABLE_COMPANION_ACTIVITIES.includes(named)) return named;
    }
    const direct = TAG_ACTIVITY[tag] ?? TAG_ACTIVITY[tag.replace(/\s+/g, '-')];
    if (direct) return direct;
  }

  const text = normalizeText(task.title);
  if (!text) return null;

  let best: { activity: CompanionActivity; score: number } | null = null;
  for (const group of TITLE_KEYWORDS) {
    for (const word of group.words) {
      const score = keywordScore(text, normalizeText(word));
      if (score > 0 && (!best || score > best.score)) {
        best = { activity: group.activity, score };
      }
    }
  }
  return best?.activity ?? null;
}

export interface DeriveCompanionInput {
  signal: FocusSignal;
  route: NavTab;
  manual: CompanionActivity | null;
  now: number;
  /** While `now` is before this, a just-started session shows the ready beat. */
  preparingUntil: number;
}

/**
 * Resolve the single activity the companion should render.
 *
 * Precedence is deliberate:
 *   1. a running session describes the present moment;
 *   2. a session that just finished celebrates before anything else;
 *   3. a stopped session with time on the clock is paused;
 *   4. a fresh focus page is preparing;
 *   5. otherwise the current section may imply an activity;
 *   6. otherwise idle.
 *
 * A break is always resting, whether it is running or paused: the person
 * chose rest, and a break that is "paused" is not work.
 */
export function deriveCompanionActivity({
  signal,
  route,
  manual,
  now,
  preparingUntil
}: DeriveCompanionInput): CompanionActivity {
  if (signal.active && signal.mode !== 'focus') return 'resting';

  if (signal.active && signal.running) {
    if (now < preparingUntil) return 'preparing';
    // A linked task is an explicit statement about the work, so it outranks
    // the manual fallback. Manual choice covers sessions with no task (or an
    // unrecognised one).
    return classifyTaskActivity(signal.task) ?? manual ?? 'working';
  }

  if (
    signal.active &&
    signal.completedAt !== null &&
    now - signal.completedAt >= 0 &&
    now - signal.completedAt < COMPANION_COMPLETION_MS
  ) {
    return 'completed';
  }

  // Once the celebration has finished, a completed session is over. Do not
  // fall through to `paused`: a finished session is not waiting for anything.
  if (signal.active && signal.completedAt !== null && now - signal.completedAt >= COMPANION_COMPLETION_MS) {
    return 'idle';
  }

  if (signal.active) {
    return signal.remaining < signal.total ? 'paused' : 'preparing';
  }

  return routeActivityFor(route) ?? 'idle';
}

/** `mm:ss`, clamped at zero and always LTR for a stable readout. */
export function formatCompanionClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes.toString().padStart(2, '0')}:${rest.toString().padStart(2, '0')}`;
}
