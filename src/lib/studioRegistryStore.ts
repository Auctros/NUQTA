import { useSyncExternalStore } from 'react';
import type { StudioInstallation } from '../../studio-marketplace/shared/schema';
import languageLabNativePackage from '../../studio-marketplace/packages/language-lab.json';
import { StudioRegistryError, BUILT_IN_STUDIOS, createStudioRegistry, studioContributionFromPackage, type StudioRegistry } from './studioRegistry';
import { NuqtaStorageEngine, STUDIO_INSTALLATIONS_STORAGE_KEY } from './storage';

function createRegistry(installations: readonly StudioInstallation[]): StudioRegistry {
  const contributions = installations.flatMap((installation) => {
    if (installation.installed === false) return [];
    if (isBuiltInId(installation.id)) {
      console.warn(`Studio "${installation.id}" conflicts with a built-in studio and was not registered.`);
      return [];
    }
    // Older installs may still contain the pre-native declarative Language Lab package.
    // Resolve that reserved ID to the trusted, bundled native manifest instead of letting
    // a stale persisted record crash registry construction during startup.
    const packageForRegistry = installation.id === 'language-lab' &&
      installation.package.contributionType !== 'native'
      ? languageLabNativePackage
      : installation.package;
    try {
      return [studioContributionFromPackage(
        packageForRegistry,
        installation.enabled !== false,
        installation.source === 'created' ? 'local' : 'marketplace'
      )];
    } catch (error) {
      if (!(error instanceof StudioRegistryError)) throw error;
      console.warn(`Studio "${installation.id}" is unavailable: ${error.message}`);
      return [];
    }
  });
  return createStudioRegistry([], [], contributions);
}

function isBuiltInId(id: string): boolean {
  return BUILT_IN_STUDIOS.some((studio) => studio.id === id);
}

let registry = createRegistry([]);
let signature = JSON.stringify(registry.all());
const listeners = new Set<() => void>();

export function refreshStudioRegistry(
  installations: readonly StudioInstallation[] = NuqtaStorageEngine.getStudioInstallations()
): StudioRegistry {
  const next = createRegistry(installations);
  const nextSignature = JSON.stringify(next.all());
  if (nextSignature !== signature) {
    registry = next;
    signature = nextSignature;
    listeners.forEach((listener) => listener());
  }
  return registry;
}

export function getStudioRegistry(): StudioRegistry {
  return registry;
}

export function subscribeStudioRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStudioRegistry(): StudioRegistry {
  return useSyncExternalStore(subscribeStudioRegistry, getStudioRegistry, getStudioRegistry);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STUDIO_INSTALLATIONS_STORAGE_KEY) refreshStudioRegistry();
  });
}
