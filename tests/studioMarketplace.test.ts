import { describe, expect, it } from 'vitest';
import {
  isNuqtaVersionCompatible,
  isStudioCatalog,
  isStudioPackage,
  isSemverNewer
} from '../studio-marketplace/shared/schema';
import rituals from '../studio-marketplace/packages/rituals.json';

describe('studio marketplace package contract', () => {
  it('accepts the curated package and exposes runtime compatibility', () => {
    expect(isStudioPackage(rituals)).toBe(true);
    expect(rituals.minimumNuqtaVersion).toBe('0.1.0');
    expect(rituals.runtime).toBe('nuqta-web-pwa');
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
  });
});
