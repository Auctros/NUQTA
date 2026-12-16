export const STUDIO_PACKAGE_SCHEMA = 1;
export const NUQTA_RUNTIME_VERSION = '0.1.0';
export const NUQTA_RUNTIME = 'nuqta-web-pwa' as const;
export const STUDIO_CATEGORIES = ['productivity', 'wellbeing', 'learning', 'creative'] as const;
export type StudioCategory = typeof STUDIO_CATEGORIES[number];
export const STUDIO_ICONS = ['wallet', 'sun', 'book', 'book-open', 'leaf', 'brush', 'target', 'sparkle', 'coffee', 'brain', 'rocket', 'notebook'] as const;

export type StudioBlock =
  | { type: 'intro'; title: { en: string; ar: string }; body: { en: string; ar: string } }
  | { type: 'task-list'; title: { en: string; ar: string }; limit?: number }
  | { type: 'habit-summary'; title: { en: string; ar: string } }
  | { type: 'expense-summary'; title: { en: string; ar: string } }
  | { type: 'goal-list'; title: { en: string; ar: string }; limit?: number }
  | { type: 'personal-note'; id: string; title: { en: string; ar: string }; placeholder: { en: string; ar: string } };

export interface StudioPackage {
  schemaVersion: typeof STUDIO_PACKAGE_SCHEMA;
  id: string;
  version: string;
  minimumNuqtaVersion?: string;
  runtime?: typeof NUQTA_RUNTIME;
  name: { en: string; ar: string };
  description: { en: string; ar: string };
  category: StudioCategory;
  icon: string;
  permissions: Array<'tasks:read' | 'tasks:write' | 'habits:read' | 'expenses:read' | 'goals:read' | 'notes:local'>;
  blocks: StudioBlock[];
}

export interface StudioCatalogEntry extends Omit<StudioPackage, 'blocks' | 'permissions'> {
  version: string;
  packageUrl: string;
  sha256: string;
  updatedAt: string;
  blocks?: never;
  permissions?: never;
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
  notes: Record<string, string>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= 4000;
const hasOnlyKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));
const isLocaleText = (value: unknown): value is { en: string; ar: string } =>
  isObject(value) && hasOnlyKeys(value, ['en', 'ar']) && isText(value.en) && isText(value.ar);
const PERMISSIONS = ['tasks:read', 'tasks:write', 'habits:read', 'expenses:read', 'goals:read', 'notes:local'] as const;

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

export function isStudioPackage(value: unknown): value is StudioPackage {
  if (!isObject(value) || !hasOnlyKeys(value, ['schemaVersion', 'id', 'version', 'minimumNuqtaVersion', 'runtime', 'name', 'description', 'category', 'icon', 'permissions', 'blocks'])) return false;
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
  return isObject(value) &&
    value.schemaVersion === STUDIO_PACKAGE_SCHEMA &&
    typeof value.id === 'string' && /^[a-z0-9][a-z0-9-]{1,47}$/.test(value.id) &&
    typeof value.version === 'string' && /^\d+\.\d+\.\d+$/.test(value.version) &&
    (value.minimumNuqtaVersion === undefined || (typeof value.minimumNuqtaVersion === 'string' && /^\d+\.\d+\.\d+$/.test(value.minimumNuqtaVersion))) &&
    (value.runtime === undefined || value.runtime === NUQTA_RUNTIME) &&
    isLocaleText(value.name) && isLocaleText(value.description) &&
    STUDIO_CATEGORIES.includes(value.category as StudioCategory) &&
    STUDIO_ICONS.includes(value.icon as typeof STUDIO_ICONS[number]) &&
    Array.isArray(value.permissions) && value.permissions.every((p) => PERMISSIONS.includes(String(p) as typeof PERMISSIONS[number]) && (requiredPermissions.has(String(p)) || p === 'tasks:write' && requiredPermissions.has('tasks:read'))) && new Set(permissions).size === permissions.length &&
    Array.isArray(value.blocks) && value.blocks.length > 0 && value.blocks.length <= 40 && value.blocks.every(isBlock) &&
    new Set(noteIds).size === noteIds.length;
}

export function isStudioCatalog(value: unknown): value is StudioCatalog {
  if (!isObject(value) || value.schemaVersion !== STUDIO_PACKAGE_SCHEMA || typeof value.updatedAt !== 'string' || !Array.isArray(value.studios)) return false;
  const ids = new Set<string>();
  return value.studios.every((entry) => {
    if (!isObject(entry) || !hasOnlyKeys(entry, ['schemaVersion', 'id', 'version', 'minimumNuqtaVersion', 'runtime', 'name', 'description', 'category', 'icon', 'packageUrl', 'sha256', 'updatedAt']) || ids.has(String(entry.id))) return false;
    const valid = isStudioPackage({
      schemaVersion: entry.schemaVersion, id: entry.id, version: entry.version, name: entry.name,
      description: entry.description, category: entry.category, icon: entry.icon,
      permissions: [], blocks: [{ type: 'intro', title: { en: '', ar: '' }, body: { en: '', ar: '' } }]
    }) &&
      typeof entry.packageUrl === 'string' && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.sha256) &&
      typeof entry.updatedAt === 'string';
    if (valid) ids.add(String(entry.id));
    return valid;
  });
}

export function isStudioInstallations(value: unknown): value is StudioInstallation[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((item) => {
    if (!isObject(item) || !hasOnlyKeys(item, ['id', 'installedAt', 'source', 'package', 'notes']) || typeof item.id !== 'string' || ids.has(item.id) || typeof item.installedAt !== 'string' || (item.source !== 'marketplace' && item.source !== 'created') || !isStudioPackage(item.package) || item.package.id !== item.id || !isObject(item.notes)) return false;
    const noteIds = new Set(item.package.blocks.filter((block) => block.type === 'personal-note').map((block) => block.id));
    if (!Object.entries(item.notes).every(([key, note]) => noteIds.has(key) && typeof note === 'string' && note.length <= 8000)) return false;
    ids.add(item.id);
    return true;
  });
}

export function isSemverNewer(candidate: string, installed: string): boolean {
  const a = candidate.split('.').map(Number);
  const b = installed.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export function isNuqtaVersionCompatible(packageMinimum: string | undefined, runtimeVersion = NUQTA_RUNTIME_VERSION): boolean {
  if (!packageMinimum) return true;
  if (!/^\d+\.\d+\.\d+$/.test(packageMinimum) || !/^\d+\.\d+\.\d+$/.test(runtimeVersion)) return false;
  const minimum = packageMinimum.split('.').map(Number);
  const runtime = runtimeVersion.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (runtime[i] !== minimum[i]) return runtime[i] > minimum[i];
  }
  return true;
}
