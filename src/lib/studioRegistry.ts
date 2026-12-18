import {
  isNuqtaVersionCompatible,
  isStudioPackage,
  NUQTA_RUNTIME,
  NUQTA_RUNTIME_VERSION,
  NATIVE_STUDIO_RENDERER_KEYS,
  NATIVE_RENDERER_STUDIO_IDS,
  MARKETPLACE_NATIVE_STUDIO_IDS,
  STUDIO_CATEGORIES,
  STUDIO_ICONS,
  type NativeStudioRendererKey,
  type StudioCategory,
  type StudioPackage
} from '../../studio-marketplace/shared/schema';
import type { IconName } from '../components/NuqtaIcon';
export type { NativeStudioRendererKey } from '../../studio-marketplace/shared/schema';

export const STUDIO_CONTRIBUTION_SCHEMA = 1;

export const NATIVE_RENDERER_ALLOWLIST: Record<NativeStudioRendererKey, true> = Object.fromEntries(
  NATIVE_STUDIO_RENDERER_KEYS.map((key) => [key, true])
) as Record<NativeStudioRendererKey, true>;
export { NATIVE_RENDERER_STUDIO_IDS, MARKETPLACE_NATIVE_STUDIO_IDS };
export type StudioOwnership = 'built-in' | 'marketplace' | 'local';
export type StudioContributionType = 'native' | 'declarative';

export const NATIVE_STUDIO_IDS: readonly string[] = Object.values(NATIVE_RENDERER_STUDIO_IDS);
const NATIVE_STUDIO_ORDER: Record<NativeStudioRendererKey, number> = {
  'quran-view': 10,
  'reading-view': 20,
  'workout-view': 30,
  'drawing-view': 40,
  'walking-view': 50,
  'language-lab-view': 60
};

interface StudioContributionBase {
  schemaVersion: typeof STUDIO_CONTRIBUTION_SCHEMA;
  id: string;
  version: string;
  name: { en: string; ar: string };
  description: { en: string; ar: string };
  icon: IconName;
  category: StudioCategory;
  sidebar: { group: 'studios'; order: number };
  ownership: StudioOwnership;
  contributionType: StudioContributionType;
  runtime: typeof NUQTA_RUNTIME;
  minimumNuqtaVersion?: string;
  dependencies?: string[];
  dataContractVersion: number;
  enabled: boolean;
}

export interface NativeStudioContribution extends StudioContributionBase {
  ownership: 'built-in' | 'marketplace';
  contributionType: 'native';
  rendererKey: NativeStudioRendererKey;
}

export interface DeclarativeStudioContribution extends StudioContributionBase {
  ownership: 'marketplace' | 'local';
  contributionType: 'declarative';
  rendererKey?: never;
}

export type StudioContribution = NativeStudioContribution | DeclarativeStudioContribution;

export interface StudioEnablement {
  id: string;
  enabled: boolean;
}

export type StudioRegistryErrorCode =
  | 'invalid_package'
  | 'incompatible_runtime'
  | 'incompatible_version'
  | 'invalid_contribution'
  | 'unknown_renderer'
  | 'duplicate_id'
  | 'builtin_id_collision'
  | 'invalid_enablement'
  | 'missing_dependency'
  | 'disabled_dependency';

export class StudioRegistryError extends Error {
  constructor(readonly code: StudioRegistryErrorCode, message: string) {
    super(message);
    this.name = 'StudioRegistryError';
  }
}

export const BUILT_IN_STUDIOS: readonly NativeStudioContribution[] = [
  {
    schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
    id: 'quran',
    version: NUQTA_RUNTIME_VERSION,
    name: { en: 'Quran Studio', ar: 'استوديو القرآن' },
    description: { en: 'Memorization, revision, and recitation progress.', ar: 'الحفظ والمراجعة وتتبع التلاوة.' },
    icon: 'mosque',
    category: 'learning',
    sidebar: { group: 'studios', order: 10 },
    ownership: 'built-in',
    contributionType: 'native',
    rendererKey: 'quran-view',
    runtime: NUQTA_RUNTIME,
    dataContractVersion: 1,
    enabled: true
  },
  {
    schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
    id: 'reading',
    version: NUQTA_RUNTIME_VERSION,
    name: { en: 'Reading Vault', ar: 'خزانة القراءة' },
    description: { en: 'Reading sessions, books, and knowledge notes.', ar: 'جلسات القراءة والكتب وملاحظات المعرفة.' },
    icon: 'book-open',
    category: 'learning',
    sidebar: { group: 'studios', order: 20 },
    ownership: 'built-in',
    contributionType: 'native',
    rendererKey: 'reading-view',
    runtime: NUQTA_RUNTIME,
    dataContractVersion: 1,
    enabled: true
  },
  {
    schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
    id: 'workout',
    version: NUQTA_RUNTIME_VERSION,
    name: { en: 'Home Workout', ar: 'استوديو التمرين' },
    description: { en: 'Movement sessions and workout logs.', ar: 'جلسات الحركة وسجل التمارين.' },
    icon: 'dumbbell',
    category: 'wellbeing',
    sidebar: { group: 'studios', order: 30 },
    ownership: 'built-in',
    contributionType: 'native',
    rendererKey: 'workout-view',
    runtime: NUQTA_RUNTIME,
    dataContractVersion: 1,
    enabled: true
  },
  {
    schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
    id: 'walking',
    version: NUQTA_RUNTIME_VERSION,
    name: { en: 'Walking Studio', ar: 'استوديو المشي' },
    description: { en: 'Walking sessions and progress.', ar: 'جلسات المشي وتتبع التقدم.' },
    icon: 'footprints',
    category: 'wellbeing',
    sidebar: { group: 'studios', order: 50 },
    ownership: 'built-in',
    contributionType: 'native',
    rendererKey: 'walking-view',
    runtime: NUQTA_RUNTIME,
    dataContractVersion: 1,
    enabled: true
  }
];

export function isStudioId(value: unknown): value is string {
  return typeof value === 'string' && STUDIO_ID.test(value);
}

const STUDIO_ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const NATIVE_ICONS: readonly IconName[] = ['mosque', 'dumbbell', 'footprints'];
const ALLOWED_ICONS: readonly string[] = [...STUDIO_ICONS, ...NATIVE_ICONS];
const isNativeRendererKey = (value: unknown): value is NativeStudioRendererKey =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(NATIVE_RENDERER_ALLOWLIST, value);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isLocaleText = (value: unknown): value is { en: string; ar: string } =>
  isObject(value) &&
  Object.keys(value).every((key) => key === 'en' || key === 'ar') &&
  typeof value.en === 'string' && value.en.trim().length > 0 && value.en.length <= 4000 &&
  typeof value.ar === 'string' && value.ar.trim().length > 0 && value.ar.length <= 4000;

function contributionError(value: unknown): StudioRegistryErrorCode | null {
  if (!isObject(value)) return 'invalid_contribution';
  const allowedKeys = [
    'schemaVersion', 'id', 'version', 'name', 'description', 'icon', 'category',
    'sidebar', 'ownership', 'contributionType', 'runtime', 'minimumNuqtaVersion',
    'dependencies', 'dataContractVersion', 'enabled', 'rendererKey'
  ];
  if (value.schemaVersion !== STUDIO_CONTRIBUTION_SCHEMA ||
      Object.keys(value).some((key) => !allowedKeys.includes(key)) ||
      typeof value.id !== 'string' || !STUDIO_ID.test(value.id) ||
      typeof value.version !== 'string' || !SEMVER.test(value.version) ||
      !isLocaleText(value.name) || !isLocaleText(value.description) ||
      typeof value.icon !== 'string' || !ALLOWED_ICONS.includes(value.icon) ||
      !STUDIO_CATEGORIES.includes(value.category as StudioCategory) ||
      !isObject(value.sidebar) || Object.keys(value.sidebar).some((key) => key !== 'group' && key !== 'order') ||
      value.sidebar.group !== 'studios' ||
      !Number.isSafeInteger(value.sidebar.order) || Number(value.sidebar.order) < 0 ||
      value.runtime !== NUQTA_RUNTIME ||
      (value.minimumNuqtaVersion !== undefined && (typeof value.minimumNuqtaVersion !== 'string' || !SEMVER.test(value.minimumNuqtaVersion))) ||
      !Number.isSafeInteger(value.dataContractVersion) || Number(value.dataContractVersion) < 1 ||
      typeof value.enabled !== 'boolean') return 'invalid_contribution';

  if (value.dependencies !== undefined &&
      (!Array.isArray(value.dependencies) ||
       !value.dependencies.every((dependency) => typeof dependency === 'string' && STUDIO_ID.test(dependency)) ||
       new Set(value.dependencies).size !== value.dependencies.length ||
       value.dependencies.includes(value.id))) return 'invalid_contribution';

  if (value.contributionType === 'native' &&
      (value.ownership === 'built-in' || value.ownership === 'marketplace')) {
    if (!isNativeRendererKey(value.rendererKey)) return 'unknown_renderer';
    if (NATIVE_RENDERER_STUDIO_IDS[value.rendererKey] !== value.id) return 'invalid_contribution';
    if (value.ownership === 'marketplace' &&
        !MARKETPLACE_NATIVE_STUDIO_IDS.some((id) => id === value.id)) {
      return 'invalid_contribution';
    }
    return null;
  }
  if (value.contributionType === 'declarative' &&
      (value.ownership === 'marketplace' || value.ownership === 'local') &&
      !('rendererKey' in value)) return null;
  return 'invalid_contribution';
}

export function isStudioContribution(value: unknown): value is StudioContribution {
  return contributionError(value) === null;
}

export function resolveNativeRendererKey(value: unknown): NativeStudioRendererKey | null {
  return typeof value === 'string' && isNativeRendererKey(value)
    ? value
    : null;
}

export function studioContributionFromPackage(
  value: unknown,
  enabled = true,
  ownership: 'marketplace' | 'local' = 'marketplace'
): StudioContribution {
  if (!isStudioPackage(value)) {
    throw new StudioRegistryError('invalid_package', 'The Marketplace package does not match the supported schema.');
  }
  const pkg: StudioPackage = value;
  if (pkg.runtime && pkg.runtime !== NUQTA_RUNTIME) {
    throw new StudioRegistryError('incompatible_runtime', `Studio "${pkg.id}" targets an unsupported runtime.`);
  }
  if (!isNuqtaVersionCompatible(pkg.minimumNuqtaVersion)) {
    throw new StudioRegistryError('incompatible_version', `Studio "${pkg.id}" requires a newer NUQTA runtime.`);
  }
  if (pkg.contributionType === 'native') {
    if (ownership !== 'marketplace' || NATIVE_RENDERER_STUDIO_IDS[pkg.rendererKey] !== pkg.id) {
      throw new StudioRegistryError('invalid_contribution', `Studio "${pkg.id}" cannot claim this native renderer.`);
    }
    const contribution: NativeStudioContribution = {
      schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
      id: pkg.id,
      version: pkg.version,
      name: pkg.name,
      description: pkg.description,
      icon: pkg.icon as IconName,
      category: pkg.category,
      sidebar: { group: 'studios', order: NATIVE_STUDIO_ORDER[pkg.rendererKey] },
      ownership,
      contributionType: 'native',
      rendererKey: pkg.rendererKey,
      runtime: NUQTA_RUNTIME,
      ...(pkg.minimumNuqtaVersion ? { minimumNuqtaVersion: pkg.minimumNuqtaVersion } : {}),
      dataContractVersion: pkg.schemaVersion,
      enabled
    };
    const error = contributionError(contribution);
    if (error) throw new StudioRegistryError(error, `Studio "${pkg.id}" has invalid native contribution metadata.`);
    return contribution;
  }
  const contribution: DeclarativeStudioContribution = {
    schemaVersion: STUDIO_CONTRIBUTION_SCHEMA,
    id: pkg.id,
    version: pkg.version,
    name: pkg.name,
    description: pkg.description,
    icon: pkg.icon as IconName,
    category: pkg.category,
    sidebar: { group: 'studios', order: 100 },
    ownership,
    contributionType: 'declarative',
    runtime: NUQTA_RUNTIME,
    ...(pkg.minimumNuqtaVersion ? { minimumNuqtaVersion: pkg.minimumNuqtaVersion } : {}),
    dataContractVersion: pkg.schemaVersion,
    enabled
  };
  const error = contributionError(contribution);
  if (error) throw new StudioRegistryError(error, `Studio "${pkg.id}" has invalid contribution metadata.`);
  return contribution;
}

export interface StudioRegistry {
  all(): readonly StudioContribution[];
  enabled(): readonly StudioContribution[];
  get(id: string): StudioContribution | undefined;
}

export function createStudioRegistry(
  packages: readonly unknown[] = [],
  enablement: readonly StudioEnablement[] = [],
  additionalContributions: readonly unknown[] = []
): StudioRegistry {
  const enabledById = new Map<string, boolean>();
  for (const state of enablement) {
    if (!isObject(state) || typeof state.id !== 'string' || !STUDIO_ID.test(state.id) ||
        typeof state.enabled !== 'boolean' || enabledById.has(state.id)) {
      throw new StudioRegistryError('invalid_enablement', 'Studio enablement must contain unique valid IDs and boolean states.');
    }
    enabledById.set(state.id, state.enabled);
  }

  const contributions = new Map<string, StudioContribution>();
  for (const builtin of BUILT_IN_STUDIOS) {
    const error = contributionError(builtin);
    if (error) throw new StudioRegistryError(error, `Built-in studio "${builtin.id}" is invalid.`);
    contributions.set(builtin.id, { ...builtin, enabled: enabledById.get(builtin.id) ?? builtin.enabled });
  }

  for (const pkg of packages) {
    const contribution = studioContributionFromPackage(pkg, enabledById.get(isObject(pkg) && typeof pkg.id === 'string' ? pkg.id : '') ?? true);
    if (NATIVE_STUDIO_IDS.includes(contribution.id) && contribution.contributionType !== 'native') {
      throw new StudioRegistryError('builtin_id_collision', `Studio ID "${contribution.id}" is reserved for its native renderer.`);
    }
    if (contributions.has(contribution.id)) {
      const code = BUILT_IN_STUDIOS.some((studio) => studio.id === contribution.id) ? 'builtin_id_collision' : 'duplicate_id';
      throw new StudioRegistryError(code, `Studio ID "${contribution.id}" is already registered.`);
    }
    contributions.set(contribution.id, contribution);
  }

  for (const candidate of additionalContributions) {
    const error = contributionError(candidate);
    if (error) throw new StudioRegistryError(error, 'Studio contribution metadata is invalid.');
    const contribution = candidate as StudioContribution;
    if (contribution.contributionType === 'native' && contribution.ownership !== 'marketplace') {
      throw new StudioRegistryError('invalid_contribution', 'Only Marketplace native contributions may be added.');
    }
    if (contribution.contributionType === 'declarative' &&
        contribution.ownership !== 'marketplace' && contribution.ownership !== 'local') {
      throw new StudioRegistryError('invalid_contribution', 'Only Marketplace or local declarative contributions may be added.');
    }
    if (!isNuqtaVersionCompatible(contribution.minimumNuqtaVersion)) {
      throw new StudioRegistryError('incompatible_version', `Studio "${contribution.id}" requires a newer NUQTA runtime.`);
    }
    if (NATIVE_STUDIO_IDS.includes(contribution.id) && contribution.contributionType !== 'native') {
      throw new StudioRegistryError('builtin_id_collision', `Studio ID "${contribution.id}" is reserved for its native renderer.`);
    }
    if (contributions.has(contribution.id)) {
      const code = BUILT_IN_STUDIOS.some((studio) => studio.id === contribution.id) ? 'builtin_id_collision' : 'duplicate_id';
      throw new StudioRegistryError(code, `Studio ID "${contribution.id}" is already registered.`);
    }
    contributions.set(contribution.id, {
      ...contribution,
      enabled: enabledById.get(contribution.id) ?? contribution.enabled
    });
  }

  for (const contribution of contributions.values()) {
    for (const dependency of contribution.dependencies ?? []) {
      const required = contributions.get(dependency);
      if (!required) throw new StudioRegistryError('missing_dependency', `Studio "${contribution.id}" requires "${dependency}".`);
      if (contribution.enabled && !required.enabled) {
        throw new StudioRegistryError('disabled_dependency', `Studio "${contribution.id}" requires disabled studio "${dependency}".`);
      }
    }
  }

  const ordered = [...contributions.values()].sort((a, b) =>
    a.sidebar.group.localeCompare(b.sidebar.group) ||
    a.sidebar.order - b.sidebar.order ||
    a.id.localeCompare(b.id)
  );
  const byId = new Map(ordered.map((contribution) => [contribution.id, contribution]));
  return {
    all: () => ordered,
    enabled: () => ordered.filter((contribution) => contribution.enabled),
    get: (id) => byId.get(id)
  };
}
