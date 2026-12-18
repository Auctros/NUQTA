import { describe, expect, it } from 'vitest';
import { computeActivityTotals, createDefaultLanguageLabState, isLanguageLabState, loadLanguageLabState, migrateLanguageLabState } from '../src/lib/languageLab';

describe('language lab journey tracker state (v2)', () => {
  it('creates a safe empty default state', () => {
    const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    expect(state.schemaVersion).toBe(2);
    expect(state.profiles).toEqual([]);
    expect(state.sources).toEqual([]);
    expect(state.goals).toEqual([]);
    expect(state.sessions).toEqual([]);
    expect(state.observations).toEqual([]);
    expect(state.vocabNotes).toEqual([]);
    expect(isLanguageLabState(state)).toBe(true);
  });

  it('rejects invalid references and malformed states', () => {
    const state = createDefaultLanguageLabState();
    expect(isLanguageLabState({ ...state, profiles: [{ id: 'p1' }] })).toBe(false);
    expect(isLanguageLabState({ ...state, sessions: [{ ...state.sessions[0] }] })).toBe(false);
    // session referencing unknown profile
    const bad = { ...state, sessions: [{ id: 's1', profileId: 'missing', date: '2026-01-01', durationMinutes: 30, skills: ['listening'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] } as any;
    expect(isLanguageLabState(bad)).toBe(false);
  });

  it('accepts a valid populated tracking state', () => {
    const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    state.profiles.push({ id: 'p1', displayName: 'English', targetLanguage: 'en', nativeLanguage: 'ar', currentLevel: 'a2', currentLevelSource: 'self', targetLevel: 'b1', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.sources.push({ id: 'src1', profileId: 'p1', name: 'YouTube', type: 'video', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.goals.push({ id: 'g1', profileId: 'p1', title: 'Conversation', status: 'active', milestones: [{ id: 'm1', title: '5 min', done: false }], createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.sessions.push({ id: 's1', profileId: 'p1', date: '2026-01-02', durationMinutes: 45, sourceId: 'src1', skills: ['listening','speaking'], goalId: 'g1', notes: 'watched', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.observations.push({ id: 'o1', profileId: 'p1', date: '2026-01-02', kind: 'self_assessment', skill: 'listening', level: 'a2', createdAt: state.updatedAt });
    state.vocabNotes.push({ id: 'v1', profileId: 'p1', term: 'book', meaning: '????', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    expect(isLanguageLabState(state)).toBe(true);
  });

  it('migrates v1 quiz/attempt data to v2 without data loss (profiles/vocab archived safely)', () => {
    const v1 = {
      schemaVersion: 1,
      profiles: [{ id: 'p1', learnerLanguage: 'ar', targetLanguage: 'en', displayName: 'Learner', levelSelf: 'beginner', goals: ['travel'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
      sessions: [{ id: 's1', profileId: 'p1', mode: 'learn', exerciseOrder: ['e1'], currentIndex: 0, status: 'active', startedAt: '2026-01-01T00:00:00.000Z', lastActiveAt: '2026-01-01T00:00:00.000Z', attemptIds: ['a1'] }],
      attempts: [{ id: 'a1', profileId: 'p1', sessionId: 's1', exerciseId: 'e1', exerciseType: 'mcq', skill: 'vocabulary', evidenceMode: 'recognition', itemIds: [], promptSnapshot: 'p', expected: 'x', response: 'x', result: 'correct', score: 1, hintsUsed: 0, submittedAt: '2026-01-01T00:00:00.000Z' }],
      vocab: [{ id: 'v1', profileId: 'p1', term: 'book', meaning: '????', languageCode: 'en', examples: [{ text: 'a book' }], tags: [], source: 'manual', createdAt: '2026-01-01T00:00:00.000Z' }],
      vocabProgress: [{ vocabId: 'v1', profileId: 'p1', buckets: { recognition:{seen:1,correct:1,partial:0,incorrect:0,streakCorrect:1}, cued_recall:{seen:0,correct:0,partial:0,incorrect:0,streakCorrect:0}, free_recall:{seen:0,correct:0,partial:0,incorrect:0,streakCorrect:0}, production:{seen:0,correct:0,partial:0,incorrect:0,streakCorrect:0} }, scheduler: { algorithm:'leitner-lite-v1', box:1, dueAt:'2026-01-01T00:00:00.000Z', lapseCount:0 }, updatedAt:'2026-01-01T00:00:00.000Z' }],
      reviewQueue: [],
      contentVersion: 'seed-en-ar-v1',
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    const migrated = migrateLanguageLabState(v1);
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(2);
    expect(migrated?.profiles[0]).toMatchObject({ id:'p1', targetLanguage:'en', nativeLanguage:'ar', currentLevel:'beginner' });
    expect(migrated?.vocabNotes[0]).toMatchObject({ id:'v1', term:'book', meaning:'????' });
    expect(migrated?.sessions).toEqual([]); // quiz sessions not faked as journey sessions
    expect(migrated?.legacyArchive?.attempts).toHaveLength(1);
    expect(migrated?.legacyArchive?.vocabProgress).toHaveLength(1);
    expect(isLanguageLabState(migrated)).toBe(true);
  });

  it('rejects unknown future schema versions', () => {
    const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    expect(migrateLanguageLabState({ ...state, schemaVersion: 999 })).toBeNull();
  });

  it('falls back safely on corrupt raw', () => {
    expect(loadLanguageLabState('{broken')).toEqual(expect.objectContaining({ schemaVersion: 2, profiles: [] }));
    expect(loadLanguageLabState(null)).toEqual(expect.objectContaining({ schemaVersion: 2, profiles: [] }));
  });

  it('computes deterministic activity totals from session records (no proficiency inference, no skill-time inflation)', () => {
    const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    state.profiles.push({ id:'p1', displayName:'English', targetLanguage:'en', currentLevel:'beginner', status:'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.sources.push({ id:'src1', profileId:'p1', name:'YT', type:'video', status:'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.sessions.push(
      { id:'s1', profileId:'p1', date:'2026-01-01', durationMinutes:30, skills:['listening'], createdAt: state.updatedAt, updatedAt: state.updatedAt },
      { id:'s2', profileId:'p1', date:'2026-01-02', durationMinutes:60, skills:['speaking','listening'], sourceId:'src1', createdAt: state.updatedAt, updatedAt: state.updatedAt },
      { id:'s3', profileId:'p1', date:'2026-01-03', durationMinutes:20, skills:[], createdAt: state.updatedAt, updatedAt: state.updatedAt },
    );
    const totals = computeActivityTotals(state, { profileId:'p1' });
    // total minutes are real recorded durations (no inflation from multi-skill sessions)
    expect(totals.sessionCount).toBe(3);
    expect(totals.totalMinutes).toBe(110);
    // skill distribution is session counts (honest), not fabricated minute splits
    expect(totals.bySkillSessions).toEqual({ listening:2, reading:0, speaking:1, writing:0, vocabulary:0, grammar:0 });
    expect(totals.bySourceMinutes).toEqual({ __none__:50, src1:60 });
    expect('proficiency' in (totals as any)).toBe(false);
    expect('bySkill' in (totals as any)).toBe(false);
  });

  it('rejects cross-profile references (session/source, session/goal, note/source)', () => {
    const base = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
    base.profiles.push(
      { id:'p1', displayName:'English', targetLanguage:'en', currentLevel:'beginner', status:'active', createdAt: base.updatedAt, updatedAt: base.updatedAt },
      { id:'p2', displayName:'French', targetLanguage:'fr', currentLevel:'beginner', status:'active', createdAt: base.updatedAt, updatedAt: base.updatedAt },
    );
    base.sources.push({ id:'src2', profileId:'p2', name:'Book', type:'book', status:'active', createdAt: base.updatedAt, updatedAt: base.updatedAt });
    base.goals.push({ id:'g2', profileId:'p2', title:'Goal', status:'active', milestones:[], createdAt: base.updatedAt, updatedAt: base.updatedAt });

    const crossSource = structuredClone(base);
    crossSource.sessions.push({ id:'s1', profileId:'p1', date:'2026-01-01', durationMinutes:10, sourceId:'src2', skills:['reading'], createdAt: base.updatedAt, updatedAt: base.updatedAt });
    expect(isLanguageLabState(crossSource)).toBe(false);

    const crossGoal = structuredClone(base);
    crossGoal.sessions.push({ id:'s2', profileId:'p1', date:'2026-01-01', durationMinutes:10, goalId:'g2', skills:['reading'], createdAt: base.updatedAt, updatedAt: base.updatedAt });
    expect(isLanguageLabState(crossGoal)).toBe(false);

    const crossNote = structuredClone(base);
    crossNote.vocabNotes.push({ id:'n1', profileId:'p1', term:'bonjour', status:'active', sourceId:'src2', createdAt: base.updatedAt, updatedAt: base.updatedAt });
    expect(isLanguageLabState(crossNote)).toBe(false);

    // same-profile references are valid
    const ok = structuredClone(base);
    ok.sources.push({ id:'src1', profileId:'p1', name:'YT', type:'video', status:'active', createdAt: base.updatedAt, updatedAt: base.updatedAt });
    ok.goals.push({ id:'g1', profileId:'p1', title:'G', status:'active', milestones:[], createdAt: base.updatedAt, updatedAt: base.updatedAt });
    ok.sessions.push({ id:'s3', profileId:'p1', date:'2026-01-01', durationMinutes:10, sourceId:'src1', goalId:'g1', skills:['reading'], createdAt: base.updatedAt, updatedAt: base.updatedAt });
    ok.vocabNotes.push({ id:'n2', profileId:'p1', term:'book', status:'active', sourceId:'src1', createdAt: base.updatedAt, updatedAt: base.updatedAt });
    expect(isLanguageLabState(ok)).toBe(true);
  });
});
