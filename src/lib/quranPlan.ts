import { AyahRange, QuranPersonalPlan, QuranJuzBoundary, SurahMemorizationState } from '../types';
import { QURAN_SURAHS, getSurahMeta, TOTAL_QURAN_AYAHS } from './quranData';

// Madinah mushaf juz starts, represented by the first ayah of each juz.
export const QURAN_JUZ_BOUNDARIES: QuranJuzBoundary[] = [
  [1,1,1],[2,2,142],[3,2,253],[4,3,93],[5,4,24],[6,4,148],[7,5,82],[8,6,111],[9,7,88],[10,8,41],
  [11,9,93],[12,11,6],[13,12,53],[14,15,1],[15,17,1],[16,18,75],[17,21,1],[18,23,1],[19,25,21],[20,27,56],
  [21,29,46],[22,33,31],[23,36,28],[24,39,32],[25,41,47],[26,46,1],[27,51,31],[28,58,1],[29,67,1],[30,78,1]
].map(([juzNumber, surahNumber, ayahNumber]) => ({ juzNumber, surahNumber, ayahNumber }));

export const quranOrdinal = (surahNumber: number, ayahNumber: number): number =>
  QURAN_SURAHS.filter((surah) => surah.number < surahNumber).reduce((sum, surah) => sum + surah.totalAyahs, 0) +
  Math.max(0, Math.min(getSurahMeta(surahNumber).totalAyahs, ayahNumber));

export const quranStatesFromRanges = (selection: Record<number, AyahRange[]>): SurahMemorizationState[] =>
  QURAN_SURAHS.map((surah) => {
    const sorted = (selection[surah.number] || []).map((range) => ({
      start: Math.max(1, Math.min(surah.totalAyahs, range.start)),
      end: Math.max(1, Math.min(surah.totalAyahs, range.end))
    })).filter((range) => range.end >= range.start).sort((a, b) => a.start - b.start);
    const merged: AyahRange[] = [];
    sorted.forEach((range) => {
      const last = merged[merged.length - 1];
      if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
      else merged.push({ ...range });
    });
    const count = merged.reduce((sum, range) => sum + range.end - range.start + 1, 0);
    return {
      surahNumber: surah.number,
      status: count === 0 ? 'not_started' : count === surah.totalAyahs ? 'completed' : 'in_progress',
      memorizedAyahsRanges: merged,
      memorizedAyahsCount: count
    };
  });

export const nextUnmemorizedAyah = (states: SurahMemorizationState[]) => {
  for (const surah of states) {
    let nextAyah = 1;
    for (const range of surah.memorizedAyahsRanges) {
      if (range.start > nextAyah) return { surahNumber: surah.surahNumber, ayahNumber: nextAyah };
      nextAyah = Math.max(nextAyah, range.end + 1);
    }
    if (nextAyah <= getSurahMeta(surah.surahNumber).totalAyahs) return { surahNumber: surah.surahNumber, ayahNumber: nextAyah };
  }
  return { surahNumber: 114, ayahNumber: 6 };
};

const globalOffset = (surahNumber: number, ayahNumber: number): number =>
  quranOrdinal(surahNumber, ayahNumber) - 1;

const locationAt = (offset: number): { surahNumber: number; ayahNumber: number } => {
  let remaining = Math.max(0, Math.min(TOTAL_QURAN_AYAHS - 1, offset));
  for (const surah of QURAN_SURAHS) {
    if (remaining < surah.totalAyahs) return { surahNumber: surah.number, ayahNumber: remaining + 1 };
    remaining -= surah.totalAyahs;
  }
  return { surahNumber: 114, ayahNumber: 6 };
};

export const quranJuzSegments = (juzNumber: number) => {
  const current = QURAN_JUZ_BOUNDARIES[juzNumber - 1];
  const next = QURAN_JUZ_BOUNDARIES[juzNumber] || null;
  if (!current) return [];
  const startOffset = globalOffset(current.surahNumber, current.ayahNumber);
  const endOffset = next ? globalOffset(next.surahNumber, next.ayahNumber) - 1 : TOTAL_QURAN_AYAHS - 1;
  const start = locationAt(startOffset);
  const end = locationAt(endOffset);
  return QURAN_SURAHS.filter((surah) => surah.number >= start.surahNumber && surah.number <= end.surahNumber).map((surah) => ({
    surahNumber: surah.number,
    startAyah: surah.number === start.surahNumber ? start.ayahNumber : 1,
    endAyah: surah.number === end.surahNumber ? end.ayahNumber : surah.totalAyahs
  }));
};

export const buildQuranPlan = (plan: QuranPersonalPlan, memorizedSurahs: SurahMemorizationState[]) => {
  const target = quranOrdinal(plan.targetSurahNumber, plan.targetAyahNumber);
  const memorizedBeforeTarget = memorizedSurahs.reduce((sum, surah) => {
    const before = surah.surahNumber < plan.targetSurahNumber ? Infinity : surah.surahNumber === plan.targetSurahNumber ? plan.targetAyahNumber : 0;
    return sum + surah.memorizedAyahsRanges.reduce((portion, range) => portion + Math.max(0, Math.min(range.end, before) - range.start + 1), 0);
  }, 0);
  const remainingAyahs = Math.max(0, target - memorizedBeforeTarget);
  const memorizationDays = Math.max(1, Math.round(plan.targetMonths * 4.345 * plan.daysPerWeek));
  const dailyTargetAyahs = remainingAyahs ? Math.max(1, Math.ceil(remainingAyahs / memorizationDays)) : 0;
  const expectedMinutes = Math.ceil(dailyTargetAyahs * 1.8 + 8);
  const pace = plan.minutesPerDay >= expectedMinutes ? 'steady' : 'tight';
  return { remainingAyahs, dailyTargetAyahs, expectedMinutes, pace };
};
