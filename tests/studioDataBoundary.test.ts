import { describe, expect, it, vi } from 'vitest';
import { NuqtaStorageEngine, STUDIO_INSTALLATIONS_STORAGE_KEY, STUDIO_USER_DATA_STORAGE_KEY } from '../src/lib/storage';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import { BACKUP_VERSION, parseBackup } from '../src/lib/backupSchema';
import {
  isStudioPackage,
  type StudioInstallation,
  type StudioPackage,
  type StudioUserData
} from '../studio-marketplace/shared/schema';
import rituals from '../studio-marketplace/packages/rituals-1.0.1.json';
import languageLabNative from '../studio-marketplace/packages/language-lab.json';

const validRituals: StudioPackage = (() => {
  const candidate: unknown = rituals;
  if (!isStudioPackage(candidate)) throw new Error('Rituals test package failed schema validation.');
  return candidate;
})();

const packageWith = (id: string, version = validRituals.version): StudioPackage => {
  const candidate: unknown = { ...validRituals, id, version };
  if (!isStudioPackage(candidate)) throw new Error('Rituals test package failed schema validation.');
  return candidate;
};

const installation: StudioInstallation = {
  id: 'rituals',
  installedAt: '2026-12-16T00:00:00.000Z',
  source: 'marketplace',
  package: validRituals
};

describe('Studio package and user-data boundary', () => {
  it('migrates legacy notes and soft-uninstalls into separate durable user data', async () => {
    const legacy = [
      { ...installation, installed: true, notes: { intention: 'Old note', reflection: 'Keep this' } },
      {
        ...installation,
        id: 'removed-rituals',
        package: packageWith('removed-rituals'),
        installed: false,
        notes: { intention: 'Retain after removal' }
      }
    ];
    const existing: StudioUserData[] = [
      { id: 'rituals', notes: { intention: 'Newer note' } }
    ];
    localStorage.setItem(STUDIO_INSTALLATIONS_STORAGE_KEY, JSON.stringify(legacy));
    localStorage.setItem(STUDIO_USER_DATA_STORAGE_KEY, JSON.stringify(existing));

    expect(NuqtaStorageEngine.migrateStudioInstallationData()).toBe(true);

    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([installation]);
    expect(NuqtaStorageEngine.getStudioUserData()).toEqual([
      { id: 'removed-rituals', notes: { intention: 'Retain after removal' } },
      { id: 'rituals', notes: { intention: 'Newer note', reflection: 'Keep this' } }
    ]);
    await vi.waitFor(async () => {
      expect(await NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS)).toEqual([installation]);
      expect(await NuqtaIndexedDB.getAll<StudioUserData>(STORES.STUDIO_USER_DATA)).toEqual(NuqtaStorageEngine.getStudioUserData());
    });
  });

  it('upgrades a stale declarative Language Lab installation without touching its data', async () => {
    const legacyLanguageLab: StudioInstallation = {
      id: 'language-lab',
      installedAt: '2026-12-16T00:00:00.000Z',
      source: 'marketplace',
      package: packageWith('language-lab'),
      enabled: false
    };
    const personalStudioData: StudioUserData[] = [
      { id: 'language-lab', notes: { reflection: 'Keep this note' } }
    ];
    const languageLabState = JSON.stringify({ sentinel: 'must-not-change' });
    localStorage.setItem(STUDIO_INSTALLATIONS_STORAGE_KEY, JSON.stringify([legacyLanguageLab]));
    localStorage.setItem(STUDIO_USER_DATA_STORAGE_KEY, JSON.stringify(personalStudioData));
    localStorage.setItem('nuqta_language_lab_v1', languageLabState);

    expect(NuqtaStorageEngine.migrateStudioInstallationData()).toBe(true);

    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([{
      ...legacyLanguageLab,
      package: languageLabNative,
      enabled: false
    }]);
    expect(NuqtaStorageEngine.getStudioUserData()).toEqual(personalStudioData);
    expect(localStorage.getItem('nuqta_language_lab_v1')).toBe(languageLabState);
    await vi.waitFor(async () => {
      expect(await NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS)).toEqual(
        NuqtaStorageEngine.getStudioInstallations()
      );
    });
  });

  it('keeps notes through package removal, reinstall, and a current-format backup round trip', () => {
    expect(NuqtaStorageEngine.saveStudioInstallations([installation])).toBe(true);
    expect(NuqtaStorageEngine.saveStudioNote('rituals', 'intention', 'Keep my intention')).toBe(true);

    const backup = NuqtaStorageEngine.exportFullBackup();
    const parsedBackup = JSON.parse(backup);
    expect(parsedBackup.version).toBe(BACKUP_VERSION);
    expect(parsedBackup.version).toBe(8);
    expect(parsedBackup.data.studioInstallations[0]).not.toHaveProperty('notes');
    expect(parsedBackup.data.studioUserData).toEqual([
      { id: 'rituals', notes: { intention: 'Keep my intention' } }
    ]);

    expect(NuqtaStorageEngine.saveStudioInstallations([])).toBe(true);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my intention' });
    expect(NuqtaStorageEngine.saveStudioInstallations([{
      ...installation,
      package: packageWith('rituals', '1.0.2')
    }])).toBe(true);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my intention' });

    expect(NuqtaStorageEngine.saveStudioInstallations([])).toBe(true);
    expect(NuqtaStorageEngine.saveStudioUserData([])).toBe(true);
    expect(NuqtaStorageEngine.importBackup(backup)).toMatchObject({ ok: true, version: 8 });
    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([installation]);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my intention' });
  });

  it('migrates v5 backups by moving notes and dropping soft-uninstalled package records', () => {
    const legacyBackup = {
      app: 'nuqta',
      version: 5,
      exportedAt: '2026-12-16T00:00:00.000Z',
      data: {
        studioInstallations: [
          { ...installation, notes: { reflection: 'Legacy backup note' } },
          {
            ...installation,
            id: 'removed-rituals',
            package: packageWith('removed-rituals'),
            installed: false,
            notes: { reflection: 'Kept after soft uninstall' }
          }
        ]
      }
    };
    const json = JSON.stringify(legacyBackup);
    const parsed = parseBackup(json);

    expect(parsed).toMatchObject({
      ok: true,
      version: 5,
      data: {
        studioInstallations: [installation],
        studioUserData: [
          { id: 'removed-rituals', notes: { reflection: 'Kept after soft uninstall' } },
          { id: 'rituals', notes: { reflection: 'Legacy backup note' } }
        ]
      }
    });
    expect(NuqtaStorageEngine.importBackup(json)).toMatchObject({ ok: true, version: 5 });
    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([installation]);
    expect(NuqtaStorageEngine.getStudioNotes('removed-rituals')).toEqual({ reflection: 'Kept after soft uninstall' });
  });
});
