import { describe, expect, it } from 'vitest';
import {
  isNuqtaVersionCompatible,
  isStudioCatalog,
  isStudioInstallations,
  isMarketplaceNativeStudio,
  isStudioPackage,
  isSemverNewer,
  isStudioUserData,
  separateStudioUserData
} from '../studio-marketplace/shared/schema';
import type { StudioInstallation, StudioPackage } from '../studio-marketplace/shared/schema';
import creativeProjects from '../studio-marketplace/packages/creative-projects.json';
import languageLab from '../studio-marketplace/packages/language-lab.json';
import moneyStudio from '../studio-marketplace/packages/money-studio.json';
import rituals from '../studio-marketplace/packages/rituals.json';

const validatedRituals: StudioPackage = (() => {
  const candidate: unknown = rituals;
  if (!isStudioPackage(candidate)) throw new Error('Rituals test package failed schema validation.');
  return candidate;
})();

const ritualsWithId = (id: string): StudioPackage => {
  const candidate: unknown = { ...rituals, id };
  if (!isStudioPackage(candidate)) throw new Error('Rituals test package failed schema validation.');
  return candidate;
};

describe('studio marketplace package contract', () => {
  const nativeDrawing = {
    schemaVersion: 1,
    id: 'drawing',
    version: '1.0.0',
    minimumNuqtaVersion: '0.1.0',
    runtime: 'nuqta-web-pwa',
    name: { en: 'Creative Art Studio', ar: 'استوديو الرسم' },
    description: { en: 'A native drawing studio.', ar: 'استوديو رسم مدمج.' },
    category: 'creative',
    icon: 'brush',
    contributionType: 'native',
    rendererKey: 'drawing-view'
  };

  it('accepts the curated package and exposes runtime compatibility', () => {
    expect(isStudioPackage(rituals)).toBe(true);
    expect(rituals.minimumNuqtaVersion).toBe('0.1.0');
    expect(rituals.runtime).toBe('nuqta-web-pwa');
  });

  it('keeps existing declarative packages valid and accepts only data-only native renderer references', () => {
    for (const pkg of [creativeProjects, moneyStudio, rituals]) {
      expect(isStudioPackage(pkg)).toBe(true);
    }
    expect(isStudioPackage(languageLab)).toBe(true);
    expect((languageLab as any).contributionType).toBe('native');
    expect((languageLab as any).rendererKey).toBe('language-lab-view');
    expect(isMarketplaceNativeStudio(languageLab)).toBe(true);
    expect(isStudioPackage(nativeDrawing)).toBe(true);
    expect(isMarketplaceNativeStudio(nativeDrawing)).toBe(true);
    expect(isStudioPackage({ ...nativeDrawing, rendererKey: 'remote-component' })).toBe(false);
    expect(isStudioPackage({ ...nativeDrawing, blocks: [{ type: 'intro' }] })).toBe(false);
    expect(isMarketplaceNativeStudio({ ...nativeDrawing, id: 'quran', rendererKey: 'quran-view' })).toBe(false);
    expect(isStudioPackage({ ...rituals, rendererKey: 'drawing-view' })).toBe(false);
  });

  it('rejects unknown fields and incompatible runtime metadata', () => {
    expect(isStudioPackage({ ...rituals, execute: 'alert(1)' })).toBe(false);
    expect(isStudioPackage({ ...rituals, runtime: 'node' })).toBe(false);
  });

  it('compares semver and NUQTA compatibility', () => {
    expect(isSemverNewer('1.2.0', '1.1.9')).toBe(true);
    expect(isSemverNewer('1.1.9', '1.2.0')).toBe(false);
    expect(isNuqtaVersionCompatible('0.1.0', '0.1.0')).toBe(true);
    expect(isNuqtaVersionCompatible('0.2.0', '0.1.0')).toBe(false);
  });

  it('accepts and rejects catalog entries conservatively', () => {
    const catalog = {
      schemaVersion: 1,
      updatedAt: '2026-12-16T00:00:00.000Z',
      studios: [{
        schemaVersion: 1,
        id: 'rituals',
        version: '1.0.0',
        minimumNuqtaVersion: '0.1.0',
        runtime: 'nuqta-web-pwa',
        name: rituals.name,
        description: rituals.description,
        category: rituals.category,
        icon: rituals.icon,
        packageUrl: 'https://example.workers.dev/v1/studios/rituals/1.0.0',
        sha256: 'a'.repeat(64),
        updatedAt: '2026-12-16T00:00:00.000Z'
      }]
    };
    expect(isStudioCatalog(catalog)).toBe(true);
    expect(isStudioCatalog({ ...catalog, studios: [{ ...catalog.studios[0], sha256: 'bad' }] })).toBe(false);
    const nativeCatalog = {
      ...catalog,
      studios: [{
        ...nativeDrawing,
        packageUrl: 'https://example.workers.dev/v1/studios/drawing/1.0.0',
        sha256: 'b'.repeat(64),
        updatedAt: '2026-12-16T00:00:00.000Z'
      }, {
        ...(languageLab as any),
        packageUrl: 'https://example.workers.dev/v1/studios/language-lab/2.0.0',
        sha256: 'c'.repeat(64),
        updatedAt: '2026-12-16T00:00:00.000Z'
      }]
    };
    expect(isStudioCatalog(nativeCatalog)).toBe(true);
  });

  it('accepts legacy installations while keeping the new install record package-only', () => {
    const legacy = {
      id: rituals.id,
      installedAt: '2026-12-16T00:00:00.000Z',
      source: 'marketplace',
      package: rituals,
      notes: { intention: 'Keep this note' }
    };
    expect(isStudioInstallations([legacy])).toBe(true);
    expect(isStudioInstallations([{ ...legacy, installed: false, enabled: false }])).toBe(true);
    expect(isStudioInstallations([{ ...legacy, notes: undefined }])).toBe(true);

    const updatedPackage = {
      ...rituals,
      version: '1.0.2',
      permissions: ['tasks:read', 'tasks:write'],
      blocks: rituals.blocks.filter((block: any) => block.type !== 'personal-note')
    };
    expect(isStudioInstallations([{ ...legacy, package: updatedPackage, installed: false }])).toBe(true);
    expect(isStudioInstallations([{ ...legacy, notes: { 'invalid key': 'not allowed' } }])).toBe(false);
  });

  it('moves legacy notes to durable studio user data and drops soft-uninstalled package records', () => {
    const active: StudioInstallation = {
      id: rituals.id,
      installedAt: '2026-12-16T00:00:00.000Z',
      source: 'marketplace' as const,
      package: validatedRituals,
      notes: { intention: 'Legacy note', extra: 'Keep even if the package changes' }
    };
    const removed: StudioInstallation = { ...active, id: 'old-rituals', package: ritualsWithId('old-rituals'), installed: false };
    const existing = [{ id: rituals.id, notes: { intention: 'Newer saved note' } }];
    const migrated = separateStudioUserData([active, removed], existing);

    expect(migrated.installations).toHaveLength(1);
    expect(migrated.installations[0]).not.toHaveProperty('notes');
    expect(migrated.installations[0]).not.toHaveProperty('installed');
    expect(migrated.userData).toEqual([
      { id: 'old-rituals', notes: { intention: 'Legacy note', extra: 'Keep even if the package changes' } },
      { id: rituals.id, notes: { intention: 'Newer saved note', extra: 'Keep even if the package changes' } }
    ]);
    expect(isStudioUserData(migrated.userData)).toBe(true);
  });
});
