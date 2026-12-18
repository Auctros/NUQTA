import { describe, expect, it } from 'vitest';
import creativeProjects from '../studio-marketplace/packages/creative-projects.json';
import languageLab from '../studio-marketplace/packages/language-lab.json';
import moneyStudio from '../studio-marketplace/packages/money-studio.json';
import rituals from '../studio-marketplace/packages/rituals-1.0.1.json';
import { isStudioPackage, type NativeStudioPackage } from '../studio-marketplace/shared/schema';
import {
  BUILT_IN_STUDIOS,
  createStudioRegistry,
  isStudioContribution,
  resolveNativeRendererKey,
  studioContributionFromPackage,
  StudioRegistryError
} from '../src/lib/studioRegistry';

const existingDeclarativePackages = [creativeProjects, moneyStudio, rituals];
const nativeDrawing: NativeStudioPackage = {
  schemaVersion: 1,
  id: 'drawing',
  version: '1.0.0',
  minimumNuqtaVersion: '0.1.0',
  runtime: 'nuqta-web-pwa',
  name: { en: 'Creative Art Studio', ar: 'استوديو الرسم' },
  description: { en: 'A dedicated space for drawing practice.', ar: 'مساحة مخصصة لممارسة الرسم.' },
  category: 'creative',
  icon: 'brush',
  contributionType: 'native',
  rendererKey: 'drawing-view'
};

describe('studio contribution registry', () => {
  it('registers the built-in native studios and resolves allowlisted renderer keys', () => {
    const registry = createStudioRegistry();

    expect(registry.all()).toHaveLength(BUILT_IN_STUDIOS.length);
    expect(registry.get('quran')?.contributionType).toBe('native');
    expect(registry.get('quran')?.ownership).toBe('built-in');
    expect(resolveNativeRendererKey('quran-view')).toBe('quran-view');
    expect(resolveNativeRendererKey('language-lab-view')).toBe('language-lab-view');
    expect(resolveNativeRendererKey('remote-component')).toBeNull();
    expect(resolveNativeRendererKey('toString')).toBeNull();
  });

  it('adapts existing declarative packages without changing their schema', () => {
    const registry = createStudioRegistry(existingDeclarativePackages);

    for (const pkg of existingDeclarativePackages) {
      expect(isStudioPackage(pkg)).toBe(true);
      expect(registry.get(pkg.id)).toMatchObject({
        id: pkg.id,
        version: pkg.version,
        contributionType: 'declarative',
        ownership: 'marketplace',
        enabled: true
      });
    }
    expect(registry.get('rituals')?.dataContractVersion).toBe(1);
  });

  it('registers a Marketplace native manifest only for its matching trusted renderer', () => {
    const registry = createStudioRegistry([nativeDrawing, languageLab]);

    expect(registry.get('drawing')).toMatchObject({
      id: 'drawing',
      contributionType: 'native',
      ownership: 'marketplace',
      rendererKey: 'drawing-view',
      enabled: true
    });
    expect(registry.get('language-lab')).toMatchObject({
      id: 'language-lab',
      contributionType: 'native',
      ownership: 'marketplace',
      rendererKey: 'language-lab-view',
      enabled: true
    });
    expect(BUILT_IN_STUDIOS.some((studio) => studio.id === 'drawing')).toBe(false);
    expect(() => createStudioRegistry([{ ...nativeDrawing, id: 'quran' }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'invalid_contribution' }));
    expect(() => createStudioRegistry([{ ...nativeDrawing, rendererKey: 'quran-view' }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'invalid_contribution' }));
    expect(() => createStudioRegistry([{ ...nativeDrawing, id: 'quran', rendererKey: 'quran-view' }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'invalid_contribution' }));
  });

  it('rejects duplicate package IDs and attempts to shadow a built-in', () => {
    expect(() => createStudioRegistry([rituals, { ...moneyStudio, id: rituals.id }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'duplicate_id' }));
    expect(() => createStudioRegistry([{ ...rituals, id: 'quran' }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'builtin_id_collision' }));
  });

  it('rejects unknown renderer keys and malformed contribution metadata', () => {
    expect(isStudioContribution({ ...BUILT_IN_STUDIOS[0], rendererKey: 'remote-component' })).toBe(false);
    expect(() => createStudioRegistry([], [], [{ ...BUILT_IN_STUDIOS[0], rendererKey: 'remote-component' }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'unknown_renderer' }));
    expect(() => studioContributionFromPackage({ ...rituals, icon: 'not-an-icon' }))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'invalid_package' }));
    expect(isStudioContribution({ ...BUILT_IN_STUDIOS[0], sidebar: { group: 'unknown', order: 10 } })).toBe(false);
  });

  it('validates declared dependencies against the completed registry', () => {
    const contribution = studioContributionFromPackage(rituals);
    const withDependency = { ...contribution, id: 'rituals-plus', dependencies: ['quran'] };
    expect(createStudioRegistry([], [], [withDependency]).get('rituals-plus')?.dependencies).toEqual(['quran']);
    expect(() => createStudioRegistry([], [], [{ ...withDependency, dependencies: ['missing-studio'] }]))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'missing_dependency' }));
  });

  it('rejects incompatible runtime requirements', () => {
    expect(() => studioContributionFromPackage({ ...rituals, minimumNuqtaVersion: '99.0.0' }))
      .toThrowError(expect.objectContaining<Partial<StudioRegistryError>>({ code: 'incompatible_version' }));
  });

  it('orders contributions deterministically and applies installed enablement separately', () => {
    const packages = [...existingDeclarativePackages, nativeDrawing, languageLab].reverse();
    const registry = createStudioRegistry(packages, [
      { id: 'rituals', enabled: false },
      { id: 'quran', enabled: false }
    ]);
    const ids = registry.all().map((studio) => studio.id);

    expect(ids.slice(0, 5)).toEqual(['quran', 'reading', 'workout', 'drawing', 'walking']);
    expect(ids).toContain('language-lab');
    expect(ids).toContain('creative-projects');
    expect(ids).toContain('money-studio');
    expect(ids).toContain('rituals');
    expect(registry.get('rituals')?.enabled).toBe(false);
    expect(registry.get('quran')?.enabled).toBe(false);
    expect(registry.enabled().some((studio) => studio.id === 'rituals')).toBe(false);
    expect(registry.enabled().some((studio) => studio.id === 'quran')).toBe(false);
  });
});
