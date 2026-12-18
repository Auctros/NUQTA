import { describe, expect, it } from 'vitest';
import { buildBackupFile, parseBackup } from '../src/lib/backupSchema';
import { createDefaultLanguageLabState, migrateLanguageLabState, type LanguageLabState } from '../src/lib/languageLab';

function baseData() {
  return { tasks: [], habits: [], goals: [], projects: [], focusSessions: [], healthMetrics: {}, expenses: [], savingsGoals: [], journalEntries: [], sundayReviews: [], historyAuditLogs: [] };
}

describe('backup schema language lab section (journey tracker)', () => {
  it('accepts backups without languageLab (older versions)', () => {
    const file = { app: 'nuqta', version: 6, exportedAt: '2026-01-01T00:00:00.000Z', data: baseData() };
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.languageLab).toBeUndefined();
  });

  it('round-trips a valid v2 languageLab state', () => {
    const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    state.profiles.push({ id: 'p1', displayName: 'English', targetLanguage: 'en', nativeLanguage: 'ar', currentLevel: 'beginner', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    const file = buildBackupFile({ ...baseData(), languageLab: state } as any, new Date('2026-01-01T00:00:00.000Z'));
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.languageLab?.schemaVersion).toBe(2);
      expect(parsed.data.languageLab?.profiles[0].targetLanguage).toBe('en');
    }
  });

  it('accepts and migrates a legacy v1 languageLab backup (no data loss for profiles/vocab)', () => {
    const legacyV1 = {
      schemaVersion: 1,
      profiles: [{ id: 'p1', learnerLanguage: 'ar', targetLanguage: 'en', displayName: 'Learner', levelSelf: 'beginner', goals: ['travel'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
      sessions: [{ id: 's1', profileId: 'p1', mode: 'learn', exerciseOrder: ['e1'], currentIndex: 0, status: 'active', startedAt: '2026-01-01T00:00:00.000Z', lastActiveAt: '2026-01-01T00:00:00.000Z', attemptIds: [] }],
      attempts: [{ id: 'a1', profileId: 'p1', sessionId: 's1', exerciseId: 'e1', exerciseType: 'mcq', skill: 'vocabulary', evidenceMode: 'recognition', itemIds: [], promptSnapshot: 'p', expected: 'x', response: 'x', result: 'correct', score: 1, hintsUsed: 0, submittedAt: '2026-01-01T00:00:00.000Z' }],
      vocab: [{ id: 'v1', profileId: 'p1', term: 'book', meaning: '????', languageCode: 'en', examples: [{ text: 'a book' }], tags: [], source: 'manual', createdAt: '2026-01-01T00:00:00.000Z' }],
      vocabProgress: [],
      reviewQueue: [],
      contentVersion: 'seed-en-ar-v1',
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    const file = { app: 'nuqta', version: 7, exportedAt: '2026-01-01T00:00:00.000Z', data: { ...baseData(), languageLab: legacyV1 } };
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const ll = parsed.data.languageLab as LanguageLabState;
      expect(ll.schemaVersion).toBe(2);
      expect(ll.profiles.map(p => p.id)).toEqual(['p1']);
      expect(ll.vocabNotes.map(v => v.term)).toEqual(['book']);
      // legacy quiz data preserved as archive (not driving new UI)
      expect(ll.legacyArchive?.schemaVersion).toBe(1);
      expect(ll.legacyArchive?.attempts).toHaveLength(1);
      expect(ll.sessions).toEqual([]); // old quiz-sessions not mapped as journey sessions
    }
  });

  it('rejects invalid languageLab payloads', () => {
    const file = { app: 'nuqta', version: 7, exportedAt: '2026-01-01T00:00:00.000Z', data: { ...baseData(), languageLab: { schemaVersion: 2, profiles: 'bad' } } };
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.section).toBe('languageLab');
  });
});
