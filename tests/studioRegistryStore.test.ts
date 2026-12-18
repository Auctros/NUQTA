import { afterEach, describe, expect, it } from 'vitest';
import { isStudioPackage, type StudioInstallation, type StudioPackage } from '../studio-marketplace/shared/schema';
import rituals from '../studio-marketplace/packages/rituals-1.0.1.json';
import { getStudioRegistry, refreshStudioRegistry } from '../src/lib/studioRegistryStore';

describe('studio registry legacy compatibility', () => {
  afterEach(() => {
    refreshStudioRegistry([]);
  });

  it('resolves an old declarative Language Lab install to the bundled native renderer without throwing', () => {
    const legacyCandidate: unknown = { ...rituals, id: 'language-lab' };
    if (!isStudioPackage(legacyCandidate)) throw new Error('Legacy package fixture is invalid.');
    const legacy: StudioInstallation = {
      id: 'language-lab',
      installedAt: '2026-12-16T00:00:00.000Z',
      source: 'marketplace',
      package: legacyCandidate as StudioPackage,
      enabled: true
    };

    expect(() => refreshStudioRegistry([legacy])).not.toThrow();
    expect(getStudioRegistry().get('language-lab')).toMatchObject({
      id: 'language-lab',
      version: '3.0.1',
      contributionType: 'native',
      rendererKey: 'language-lab-view',
      ownership: 'marketplace',
      enabled: true
    });
  });
});
