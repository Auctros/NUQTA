import { describe, expect, it, beforeEach, vi } from 'vitest';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import { createDefaultLanguageLabState, type LanguageLabState } from '../src/lib/languageLab';

const tick = () => new Promise((r) => setTimeout(r, 50));

function seedState(): LanguageLabState {
  const state = createDefaultLanguageLabState('2026-01-01T00:00:00.000Z');
  state.profiles.push({ id: 'p1', displayName: 'English', targetLanguage: 'en', nativeLanguage: 'ar', currentLevel: 'beginner', currentLevelSource: 'self', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
  state.sources.push({ id: 'src1', profileId: 'p1', name: 'YouTube', type: 'video', status: 'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
  state.goals.push({ id: 'g1', profileId: 'p1', title: 'Conversation', status: 'active', milestones: [{ id:'m1', title:'5 minutes', done:false }], createdAt: state.updatedAt, updatedAt: state.updatedAt });
  state.sessions.push({ id: 's1', profileId: 'p1', date: '2026-01-02', durationMinutes: 30, sourceId: 'src1', skills: ['listening'], goalId:'g1', notes: 'watched', createdAt: state.updatedAt, updatedAt: state.updatedAt });
  state.observations.push({ id:'o1', profileId:'p1', date:'2026-01-02', kind:'self_assessment', skill:'listening', level:'beginner', createdAt: state.updatedAt });
  state.vocabNotes.push({ id:'v1', profileId:'p1', term:'book', meaning:'????', status:'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
  return state;
}

describe('Language Lab storage (journey tracker)', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('returns safe default on fresh install and writes nothing when only read', () => {
    expect(NuqtaStorageEngine.getLanguageLabState()).toEqual(expect.objectContaining({ schemaVersion: 2, profiles: [], sessions: [], sources: [] }));
    expect(localStorage.getItem('nuqta_language_lab_v1')).toBeNull();
  });

  it('persists, mirrors, and recovers language lab state', async () => {
    const state = seedState();
    expect(NuqtaStorageEngine.saveLanguageLabState(state)).toBe(true);
    expect(NuqtaStorageEngine.getLanguageLabState().profiles[0].id).toBe('p1');
    await tick();
    const mirrored = await NuqtaIndexedDB.getAll<any>(STORES.LANGUAGE_LAB);
    expect(mirrored.some((r) => r.id === 'primary' && Array.isArray(r.profiles) && r.profiles.length === 1)).toBe(true);

    localStorage.removeItem('nuqta_language_lab_v1');
    expect(await NuqtaStorageEngine.recoverLanguageLabFromMirrorIfNeeded()).toBe(true);
    expect(NuqtaStorageEngine.getLanguageLabState().profiles[0].targetLanguage).toBe('en');
  });

  it('includes language lab in backup/restore round-trip', () => {
    NuqtaStorageEngine.saveLanguageLabState(seedState());
    const backup = NuqtaStorageEngine.exportFullBackup();
    localStorage.clear();
    expect(NuqtaStorageEngine.getLanguageLabState().profiles).toEqual([]);
    const res = NuqtaStorageEngine.importBackup(backup);
    expect(res.ok).toBe(true);
    const restored = NuqtaStorageEngine.getLanguageLabState();
    expect(restored.profiles.map(p=>p.id)).toEqual(['p1']);
    expect(restored.sources.map(s=>s.id)).toEqual(['src1']);
    expect(restored.sessions.map(s=>s.id)).toEqual(['s1']);
  });

  it('keeps language lab data after studio uninstall/reinstall boundary (storage-level)', () => {
    NuqtaStorageEngine.saveLanguageLabState(seedState());
    NuqtaStorageEngine.saveStudioInstallations([]);
    expect(NuqtaStorageEngine.getLanguageLabState().profiles[0].id).toBe('p1');
  });

  it('does not overwrite an invalid stored object and quarantines it on read', () => {
    localStorage.setItem('nuqta_language_lab_v1', JSON.stringify({ schemaVersion: 2, profiles: 'broken' }));
    const state = NuqtaStorageEngine.getLanguageLabState();
    expect(state.profiles).toEqual([]);
    const copies = Object.keys(localStorage).filter((k) => k.startsWith('nuqta_language_lab_v1__corrupt_'));
    expect(copies.length).toBe(1);
    expect(localStorage.getItem('nuqta_language_lab_v1')).toBe(JSON.stringify({ schemaVersion: 2, profiles: 'broken' }));
  });

  it('rejects invalid state on save (clear failure, no persistence)', () => {
    const ok = NuqtaStorageEngine.saveLanguageLabState({ schemaVersion: 2, profiles: 'broken' } as any);
    expect(ok).toBe(false);
    expect(localStorage.getItem('nuqta_language_lab_v1')).toBeNull();
  });

  it('persistence failure does not report success and preserves previous state', () => {
    NuqtaStorageEngine.saveLanguageLabState(seedState());
    const original = localStorage.setItem.bind(localStorage);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === 'nuqta_language_lab_v1') throw new Error('quota');
      return original(key, value);
    });
    const bad = seedState();
    bad.profiles[0].displayName = 'Changed';
    bad.updatedAt = '2026-01-02T00:00:00.000Z';
    expect(NuqtaStorageEngine.saveLanguageLabState(bad)).toBe(false);
    vi.restoreAllMocks();
    expect(NuqtaStorageEngine.getLanguageLabState().profiles[0].displayName).toBe('English');
  });

  it('migrates legacy v1 backup/state to v2 without losing recoverable user data (idempotent)', () => {
    const legacyV1 = {
      schemaVersion: 1,
      profiles: [{ id: 'p1', learnerLanguage: 'ar', targetLanguage: 'en', displayName: 'Learner', levelSelf: 'beginner', goals: ['travel'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
      sessions: [{ id: 's1', profileId: 'p1', mode: 'learn', exerciseOrder: ['e1'], currentIndex: 0, status: 'active', startedAt: '2026-01-01T00:00:00.000Z', lastActiveAt: '2026-01-01T00:00:00.000Z', attemptIds: [] }],
      attempts: [],
      vocab: [{ id: 'v1', profileId: 'p1', term: 'book', meaning: '????', languageCode: 'en', examples: [], tags: [], source: 'manual', createdAt: '2026-01-01T00:00:00.000Z' }],
      vocabProgress: [],
      reviewQueue: [],
      contentVersion: 'seed-en-ar-v1',
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    localStorage.setItem('nuqta_language_lab_v1', JSON.stringify(legacyV1));
    const migrated = NuqtaStorageEngine.getLanguageLabState();
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.profiles.map(p => p.id)).toEqual(['p1']);
    expect(migrated.vocabNotes.map(v => v.term)).toEqual(['book']);
    expect(migrated.legacyArchive?.schemaVersion).toBe(1);
    // saving then re-reading is stable (idempotent shape)
    expect(NuqtaStorageEngine.saveLanguageLabState(migrated)).toBe(true);
    const again = NuqtaStorageEngine.getLanguageLabState();
    expect(again.schemaVersion).toBe(2);
    expect(again.profiles).toEqual(migrated.profiles);
    expect(again.vocabNotes).toEqual(migrated.vocabNotes);
    expect(again.legacyArchive?.attempts).toHaveLength(0);
  });

  it('rejects saving cross-profile references at storage boundary', () => {
    const state = seedState();
    state.profiles.push({ id:'p2', displayName:'French', targetLanguage:'fr', currentLevel:'beginner', status:'active', createdAt: state.updatedAt, updatedAt: state.updatedAt });
    state.sessions.push({ id:'sx', profileId:'p2', date:'2026-01-03', durationMinutes:10, sourceId:'src1', skills:['listening'], createdAt: state.updatedAt, updatedAt: state.updatedAt }); // src1 belongs to p1
    expect(NuqtaStorageEngine.saveLanguageLabState(state)).toBe(false);
    expect(NuqtaStorageEngine.getLanguageLabState().sessions.find(s=>s.id==='sx')).toBeUndefined();
  });

  it('keeps existing Language Lab state when restoring a valid legacy backup without languageLab (optional-section semantics)', () => {
    NuqtaStorageEngine.saveLanguageLabState(seedState());
    const backup = JSON.parse(NuqtaStorageEngine.exportFullBackup());
    delete backup.data.languageLab;
    backup.version = 6;
    backup.data.tasks = [];
    const res = NuqtaStorageEngine.importBackup(JSON.stringify(backup));
    expect(res.ok).toBe(true);
    expect(NuqtaStorageEngine.getLanguageLabState().profiles.map(p => p.id)).toEqual(['p1']);
  });
});
