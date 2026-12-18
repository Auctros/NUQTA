export const STUDIO_PACKAGE_SCHEMA = 1;
export const NUQTA_RUNTIME_VERSION = '0.1.0';
export const NUQTA_RUNTIME = 'nuqta-web-pwa' as const;
export const STUDIO_CATEGORIES = ['productivity', 'wellbeing', 'learning', 'creative'] as const;
export type StudioCategory = typeof STUDIO_CATEGORIES[number];
export const STUDIO_ICONS = ['wallet', 'sun', 'book', 'book-open', 'leaf', 'brush', 'target', 'sparkle', 'coffee', 'brain', 'rocket', 'notebook'] as const;
export const NATIVE_STUDIO_RENDERER_KEYS = ['quran-view', 'reading-view', 'workout-view', 'drawing-view', 'walking-view', 'language-lab-view'] as const;
export type NativeStudioRendererKey = typeof NATIVE_STUDIO_RENDERER_KEYS[number];
export const NATIVE_RENDERER_STUDIO_IDS = {
  'quran-view': 'quran',
  'reading-view': 'reading',
  'workout-view': 'workout',
  'drawing-view': 'drawing',
  'walking-view': 'walking',
  'language-lab-view': 'language-lab'
} as const satisfies Record<NativeStudioRendererKey, string>;
export const MARKETPLACE_NATIVE_STUDIO_IDS = ['drawing', 'language-lab'] as const;
export type MarketplaceNativeStudioId = typeof MARKETPLACE_NATIVE_STUDIO_IDS[number];
export type StudioPermission = 'tasks:read' | 'tasks:write' | 'habits:read' | 'expenses:read' | 'goals:read' | 'notes:local';

export type StudioBlock =
  | { type: 'intro'; title: { en: string; ar: string }; body: { en: string; ar: string } }
  | { type: 'task-list'; title: { en: string; ar: string }; limit?: number }
  | { type: 'habit-summary'; title: { en: string; ar: string } }
  | { type: 'expense-summary'; title: { en: string; ar: string } }
  | { type: 'goal-list'; title: { en: string; ar: string }; limit?: number }
  | { type: 'personal-note'; id: string; title: { en: string; ar: string }; placeholder: { en: string; ar: string } };

export interface StudioPackageBase {
  schemaVersion: typeof STUDIO_PACKAGE_SCHEMA;
  id: string;
  version: string;
  minimumNuqtaVersion?: string;
  runtime?: typeof NUQTA_RUNTIME;
  name: { en: string; ar: string };
  description: { en: string; ar: string };
  category: StudioCategory;
  icon: string;
}

export interface DeclarativeStudioPackage extends StudioPackageBase {
  contributionType?: 'declarative';
  permissions: StudioPermission[];
  blocks: StudioBlock[];
}

export interface NativeStudioPackage extends StudioPackageBase {
  contributionType: 'native';
  rendererKey: NativeStudioRendererKey;
  permissions?: never;
  blocks?: never;
}

export type StudioPackage = DeclarativeStudioPackage | NativeStudioPackage;

export interface StudioCatalogEntry extends StudioPackageBase {
  contributionType?: 'declarative' | 'native';
  rendererKey?: NativeStudioRendererKey;
  packageUrl: string;
  sha256: string;
  updatedAt: string;
}

export interface StudioCatalog {
  schemaVersion: typeof STUDIO_PACKAGE_SCHEMA;
  updatedAt: string;
  studios: StudioCatalogEntry[];
}

export interface StudioInstallation {
  id: string;
  installedAt: string;
  source: 'marketplace' | 'created';
  package: StudioPackage;
  /** Read only while migrating the previous install format. */
  notes?: Record<string, string>;
  /** Read only while migrating the previous soft-uninstall format. */
  installed?: boolean;
  enabled?: boolean;
}

export interface StudioUserData {
  id: string;
  notes: Record<string, string>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= 4000;
const hasOnlyKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));
const isLocaleText = (value: unknown): value is { en: string; ar: string } =>
  isObject(value) && hasOnlyKeys(value, ['en', 'ar']) && isText(value.en) && isText(value.ar);
const PERMISSIONS: readonly StudioPermission[] = ['tasks:read', 'tasks:write', 'habits:read', 'expenses:read', 'goals:read', 'notes:local'];
const PACKAGE_BASE_KEYS = ['schemaVersion', 'id', 'version', 'minimumNuqtaVersion', 'runtime', 'name', 'description', 'category', 'icon'];
const isStudioId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,47}$/.test(value);
const isSemver = (value: unknown): value is string => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);
const isNativeRendererKey = (value: unknown): value is NativeStudioRendererKey =>
  typeof value === 'string' && NATIVE_STUDIO_RENDERER_KEYS.includes(value as NativeStudioRendererKey);

function isPackageBase(value: Record<string, unknown>): boolean {
  return value.schemaVersion === STUDIO_PACKAGE_SCHEMA &&
    isStudioId(value.id) &&
    isSemver(value.version) &&
    (value.minimumNuqtaVersion === undefined || isSemver(value.minimumNuqtaVersion)) &&
    (value.runtime === undefined || value.runtime === NUQTA_RUNTIME) &&
    isLocaleText(value.name) && isLocaleText(value.description) &&
    STUDIO_CATEGORIES.includes(value.category as StudioCategory) &&
    STUDIO_ICONS.includes(value.icon as typeof STUDIO_ICONS[number]);
}

function isBlock(value: unknown): value is StudioBlock {
  if (!isObject(value) || !isLocaleText(value.title)) return false;
  if (value.type === 'intro') return hasOnlyKeys(value, ['type', 'title', 'body']) && isLocaleText(value.body);
  if (value.type === 'task-list' || value.type === 'goal-list') {
    return hasOnlyKeys(value, ['type', 'title', 'limit']) && (value.limit === undefined || (Number.isInteger(value.limit) && Number(value.limit) >= 1 && Number(value.limit) <= 20));
  }
  if (value.type === 'habit-summary' || value.type === 'expense-summary') return hasOnlyKeys(value, ['type', 'title']);
  if (value.type === 'personal-note') return hasOnlyKeys(value, ['type', 'id', 'title', 'placeholder']) && isText(value.id) && /^[a-z0-9_-]{1,48}$/.test(String(value.id)) && isLocaleText(value.placeholder);
  return false;
}

export function isDeclarativeStudioPackage(value: unknown): value is DeclarativeStudioPackage {
  if (!isObject(value) || !isPackageBase(value) ||
      !hasOnlyKeys(value, [...PACKAGE_BASE_KEYS, 'contributionType', 'permissions', 'blocks']) ||
      (value.contributionType !== undefined && value.contributionType !== 'declarative')) return false;
  const permissions = Array.isArray(value.permissions) ? value.permissions : [];
  const blocks = Array.isArray(value.blocks) ? value.blocks : [];
  const noteIds = blocks.filter((block) => isObject(block) && block.type === 'personal-note').map((block) => String(block.id));
  const requiredPermissions = new Set<string>();
  for (const block of blocks) {
    if (!isObject(block)) continue;
    if (block.type === 'task-list') requiredPermissions.add('tasks:read');
    if (block.type === 'habit-summary') requiredPermissions.add('habits:read');
    if (block.type === 'expense-summary') requiredPermissions.add('expenses:read');
    if (block.type === 'goal-list') requiredPermissions.add('goals:read');
    if (block.type === 'personal-note') requiredPermissions.add('notes:local');
  }
  return Array.isArray(value.permissions) &&
    permissions.every((permission) => PERMISSIONS.includes(permission as StudioPermission) &&
      (requiredPermissions.has(String(permission)) || permission === 'tasks:write' && requiredPermissions.has('tasks:read'))) &&
    new Set(permissions).size === permissions.length &&
    Array.isArray(value.blocks) && blocks.length > 0 && blocks.length <= 40 &&
    blocks.every(isBlock) && new Set(noteIds).size === noteIds.length;
}

export function isStudioPackage(value: unknown): value is StudioPackage {
  if (!isObject(value) || !isPackageBase(value)) return false;
  if (value.contributionType === 'native') {
    return hasOnlyKeys(value, [...PACKAGE_BASE_KEYS, 'contributionType', 'rendererKey']) &&
      isNativeRendererKey(value.rendererKey);
  }
  return (value.contributionType === undefined || value.contributionType === 'declarative') &&
    isDeclarativeStudioPackage(value);
}

export function isMarketplaceNativeStudio(value: unknown): value is NativeStudioPackage {
  return isStudioPackage(value) &&
    value.contributionType === 'native' &&
    MARKETPLACE_NATIVE_STUDIO_IDS.includes(value.id as MarketplaceNativeStudioId) &&
    NATIVE_RENDERER_STUDIO_IDS[value.rendererKey] === value.id;
}

function isStudioCatalogEntry(value: unknown): value is StudioCatalogEntry {
  if (!isObject(value) ||
      !hasOnlyKeys(value, [...PACKAGE_BASE_KEYS, 'contributionType', 'rendererKey', 'packageUrl', 'sha256', 'updatedAt'])) return false;
  const packageMetadata = Object.fromEntries(PACKAGE_BASE_KEYS.map((key) => [key, value[key]]));
  const candidate = value.contributionType === 'native'
    ? { ...packageMetadata, contributionType: value.contributionType, rendererKey: value.rendererKey }
    : {
        ...packageMetadata,
        ...(value.contributionType === undefined ? {} : { contributionType: value.contributionType }),
        permissions: [],
        blocks: [{ type: 'intro', title: { en: '', ar: '' }, body: { en: '', ar: '' } }]
      };
  return isStudioPackage(candidate) &&
    typeof value.packageUrl === 'string' && typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sha256) && typeof value.updatedAt === 'string';
}

export function isStudioCatalog(value: unknown): value is StudioCatalog {
  if (!isObject(value) || value.schemaVersion !== STUDIO_PACKAGE_SCHEMA || typeof value.updatedAt !== 'string' || !Array.isArray(value.studios)) return false;
  const ids = new Set<string>();
  return value.studios.every((entry) => {
    if (!isStudioCatalogEntry(entry) || ids.has(entry.id)) return false;
    ids.add(entry.id);
    return true;
  });
}

export function isStudioUserData(value: unknown): value is StudioUserData[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((item) => {
    if (!isObject(item) || !hasOnlyKeys(item, ['id', 'notes']) || !isStudioId(item.id) ||
        ids.has(item.id) || !isObject(item.notes) ||
        !Object.entries(item.notes).every(([key, note]) => /^[a-z0-9_-]{1,48}$/.test(key) && typeof note === 'string' && note.length <= 8000)) return false;
    ids.add(item.id);
    return true;
  });
}

export function separateStudioUserData(
  installations: readonly StudioInstallation[],
  existingUserData: readonly StudioUserData[] = []
): { installations: StudioInstallation[]; userData: StudioUserData[] } {
  const userDataById = new Map(existingUserData.map((item) => [item.id, { id: item.id, notes: { ...item.notes } }]));
  const activeInstallations: StudioInstallation[] = [];

  for (const installation of installations) {
    if (installation.notes && Object.keys(installation.notes).length > 0) {
      const current = userDataById.get(installation.id);
      userDataById.set(installation.id, {
        id: installation.id,
        notes: { ...installation.notes, ...current?.notes }
      });
    }
    if (installation.installed === false) continue;
    const { notes: _notes, installed: _installed, ...packageRecord } = installation;
    activeInstallations.push(packageRecord);
  }

  return {
    installations: activeInstallations,
    userData: [...userDataById.values()].sort((a, b) => a.id.localeCompare(b.id))
  };
}

export function isStudioInstallations(value: unknown): value is StudioInstallation[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((item) => {
    if (!isObject(item) || !hasOnlyKeys(item, ['id', 'installedAt', 'source', 'package', 'notes', 'installed', 'enabled']) ||
        !isStudioId(item.id) || ids.has(item.id) || typeof item.installedAt !== 'string' ||
        (item.source !== 'marketplace' && item.source !== 'created') || !isStudioPackage(item.package) ||
        item.package.id !== item.id || (item.notes !== undefined && !isNoteMap(item.notes)) ||
        (item.installed !== undefined && typeof item.installed !== 'boolean') ||
        (item.enabled !== undefined && typeof item.enabled !== 'boolean')) return false;
    ids.add(item.id);
    return true;
  });
}

function isNoteMap(value: unknown): value is Record<string, string> {
  return isObject(value) &&
    Object.entries(value).every(([key, note]) => /^[a-z0-9_-]{1,48}$/.test(key) && typeof note === 'string' && note.length <= 8000);
}

export function isSemverNewer(candidate: string, installed: string): boolean {
  const a = candidate.split('.').map(Number);
  const b = installed.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export function isNuqtaVersionCompatible(packageMinimum: string | undefined, runtimeVersion = NUQTA_RUNTIME_VERSION): boolean {
  if (!packageMinimum) return true;
  if (!/^\d+\.\d+\.\d+$/.test(packageMinimum) || !/^\d+\.\d+\.\d+$/.test(runtimeVersion)) return false;
  const minimum = packageMinimum.split('.').map(Number);
  const runtime = runtimeVersion.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (runtime[i] !== minimum[i]) return runtime[i] > minimum[i];
  }
  return true;
}
