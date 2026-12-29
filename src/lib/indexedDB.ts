/**
 * NUQTA Local-First IndexedDB Engine
 * Zero external cloud dependency, zero API key requirement.
 * Stores all data client-side in browser IndexedDB with seamless migration and fallback.
 */

const DB_NAME = 'nuqta_local_db';
/**
 * v3 adds `notifications`; v4 adds `courses`; v5 adds `projects`; v6 adds `canvas`;
 * v7 adds studio installs; v8 separates retained studio user data from package records;
 * v9 adds Language Lab local learning state (profiles/sessions/attempts/review projections);
 * v10 adds the local Canvas asset store (images kept out of scene records);
 * v11 adds the local Google Calendar cache (events only, never OAuth tokens).
 * v12 adds the Journal document library, folders and local attachment blobs.
 * Bump this version whenever a store is added, otherwise `onupgradeneeded` never
 * runs on an existing install and the mirror silently writes nothing.
 */
const DB_VERSION = 12;

export const STORES = {
  TASKS: 'tasks',
  HABITS: 'habits',
  GOALS: 'goals',
  PROJECTS: 'projects',
  FOCUS: 'focus_sessions',
  HEALTH: 'health_metrics',
  EXPENSES: 'expenses',
  SAVINGS: 'savings_goals',
  JOURNAL: 'journal_entries',
  PROFILE: 'profile',
  SUNDAY_REVIEWS: 'sunday_reviews',
  HISTORY_AUDIT: 'history_audit',
  NOTIFICATIONS: 'notifications',
  COURSES: 'courses',
  CANVAS: 'canvas',
  CANVAS_ASSETS: 'canvas_assets',
  STUDIO_INSTALLS: 'studio_installs',
  STUDIO_USER_DATA: 'studio_user_data',
  LANGUAGE_LAB: 'language_lab',
  GOOGLE_CALENDAR: 'google_calendar',
  JOURNAL_DOCUMENTS: 'journal_documents',
  JOURNAL_FOLDERS: 'journal_folders',
  JOURNAL_ASSETS: 'journal_assets',
  META: 'meta'
} as const;

type StoreName = typeof STORES[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window && window.indexedDB !== null;
}

export function openNuqtaDB(): Promise<IDBDatabase> {
  if (!isIndexedDBAvailable()) {
    return Promise.reject(new Error('IndexedDB is not supported in this environment'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Keyed stores with 'id'
      if (!db.objectStoreNames.contains(STORES.TASKS)) {
        const store = db.createObjectStore(STORES.TASKS, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('scheduledDate', 'scheduledDate', { unique: false });
        store.createIndex('priority', 'priority', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.HABITS)) {
        db.createObjectStore(STORES.HABITS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.GOALS)) {
        db.createObjectStore(STORES.GOALS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.PROJECTS)) {
        db.createObjectStore(STORES.PROJECTS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.FOCUS)) {
        const store = db.createObjectStore(STORES.FOCUS, { keyPath: 'id' });
        store.createIndex('completedAt', 'completedAt', { unique: false });
      }

      // Health metrics keyed by 'date' (YYYY-MM-DD)
      if (!db.objectStoreNames.contains(STORES.HEALTH)) {
        db.createObjectStore(STORES.HEALTH, { keyPath: 'date' });
      }

      if (!db.objectStoreNames.contains(STORES.EXPENSES)) {
        const store = db.createObjectStore(STORES.EXPENSES, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SAVINGS)) {
        db.createObjectStore(STORES.SAVINGS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.JOURNAL)) {
        const store = db.createObjectStore(STORES.JOURNAL, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }

      // Singletons or keyed by id/key
      if (!db.objectStoreNames.contains(STORES.PROFILE)) {
        db.createObjectStore(STORES.PROFILE, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.SUNDAY_REVIEWS)) {
        db.createObjectStore(STORES.SUNDAY_REVIEWS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.HISTORY_AUDIT)) {
        db.createObjectStore(STORES.HISTORY_AUDIT, { keyPath: 'id' });
      }

      // v3: in-app notifications (local-only; see STORAGE_KEYS.NOTIFICATIONS).
      if (!db.objectStoreNames.contains(STORES.NOTIFICATIONS)) {
        const store = db.createObjectStore(STORES.NOTIFICATIONS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('dedupeKey', 'dedupeKey', { unique: false });
      }

      // v4: imported YouTube courses (local-only; see STORAGE_KEYS.COURSES).
      if (!db.objectStoreNames.contains(STORES.COURSES)) {
        const store = db.createObjectStore(STORES.COURSES, { keyPath: 'id' });
        store.createIndex('playlistId', 'playlistId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }

      // v6: the visual canvas is a single local-only board.
      if (!db.objectStoreNames.contains(STORES.CANVAS)) {
        db.createObjectStore(STORES.CANVAS, { keyPath: 'id' });
      }

      // v10: canvas image assets (separate from scene records so scenes stay small).
      if (!db.objectStoreNames.contains(STORES.CANVAS_ASSETS)) {
        db.createObjectStore(STORES.CANVAS_ASSETS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.STUDIO_INSTALLS)) {
        db.createObjectStore(STORES.STUDIO_INSTALLS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.STUDIO_USER_DATA)) {
        db.createObjectStore(STORES.STUDIO_USER_DATA, { keyPath: 'id' });
      }

      // v9: Language Lab state (local-only, backup/mirror integrated).
      if (!db.objectStoreNames.contains(STORES.LANGUAGE_LAB)) {
        db.createObjectStore(STORES.LANGUAGE_LAB, { keyPath: 'id' });
      }

      // v11: one local Google Calendar snapshot (events + sync metadata only).
      if (!db.objectStoreNames.contains(STORES.GOOGLE_CALENDAR)) {
        db.createObjectStore(STORES.GOOGLE_CALENDAR, { keyPath: 'id' });
      }

      // v12: Journal documents, folders and attachment blobs (local-only).
      if (!db.objectStoreNames.contains(STORES.JOURNAL_DOCUMENTS)) {
        const store = db.createObjectStore(STORES.JOURNAL_DOCUMENTS, { keyPath: 'id' });
        store.createIndex('folderId', 'folderId', { unique: false });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.JOURNAL_FOLDERS)) {
        db.createObjectStore(STORES.JOURNAL_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.JOURNAL_ASSETS)) {
        db.createObjectStore(STORES.JOURNAL_ASSETS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // Let schema upgrades / deletes from another tab proceed instead of blocking forever.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      console.warn('Failed to open NUQTA IndexedDB, falling back to LocalStorage:', request.error);
      dbPromise = null; // allow a later retry instead of caching the failure forever
      reject(request.error);
    };
  });

  return dbPromise;
}

export class NuqtaIndexedDB {
  static async getAll<T>(storeName: StoreName): Promise<T[]> {
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  static async getById<T>(storeName: StoreName, key: IDBValidKey): Promise<T | null> {
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as T) || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  static async put<T>(storeName: StoreName, item: T): Promise<void> {
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.put(item);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn(`NuqtaIndexedDB.put failed for store ${storeName}`, e);
    }
  }

  static async bulkPut<T>(storeName: StoreName, items: T[]): Promise<void> {
    if (!items || items.length === 0) return;
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        items.forEach((item) => store.put(item));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn(`NuqtaIndexedDB.bulkPut failed for store ${storeName}`, e);
    }
  }

  /**
   * Make the store an exact copy of `items` (clear + put in ONE transaction),
   * so records deleted in the app are also removed here. Resolves true on commit.
   */
  static async replaceAll<T>(storeName: StoreName, items: T[]): Promise<boolean> {
    try {
      const db = await openNuqtaDB();
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.clear();
        (items || []).forEach((item) => store.put(item));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch (e) {
      console.warn(`NuqtaIndexedDB.replaceAll failed for store ${storeName}`, e);
      return false;
    }
  }

  static async clearStore(storeName: StoreName): Promise<void> {
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn(`NuqtaIndexedDB.clearStore failed for store ${storeName}`, e);
    }
  }

  static async deleteById(storeName: StoreName, key: IDBValidKey): Promise<void> {
    try {
      const db = await openNuqtaDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn(`NuqtaIndexedDB.deleteById failed for store ${storeName}`, e);
    }
  }

  /**
   * Delete every NUQTA record from the mirror.
   *
   * Returns true ONLY when the mirror is confirmed empty: either the database is
   * positively known to not exist, or every store was cleared and committed.
   * A connection or deletion failure returns false, so callers can refuse to clear
   * localStorage and avoid a mirror that could later "recover" deleted data.
   */
  static async wipeAll(): Promise<boolean> {
    // IndexedDB is not available at all: no mirror can exist, so there is nothing
    // to wipe and nothing that could later resurrect deleted data.
    if (!isIndexedDBAvailable()) return true;

    // Distinguish "the database does not exist" from "we cannot tell".
    const exists = await databaseExists();
    if (exists === false) return true; // confirmed absent: nothing to delete

    let db: IDBDatabase;
    try {
      db = await openNuqtaDB();
    } catch (e) {
      // The connection failed. Never report this as a successful wipe unless the
      // database is positively known to be absent (which was handled above).
      console.warn('NuqtaIndexedDB.wipeAll could not open the database:', e);
      return false;
    }

    const results = await Promise.all(
      Object.values(STORES).map(
        (name) =>
          new Promise<boolean>((resolve) => {
            try {
              const tx = db.transaction(name, 'readwrite');
              tx.objectStore(name).clear();
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
              tx.onabort = () => resolve(false);
            } catch {
              resolve(false);
            }
          })
      )
    );
    return results.every(Boolean);
  }
}

/**
 * Whether the NUQTA database exists:
 *   true  -> it is present
 *   false -> it is confirmed absent
 *   null  -> existence could not be determined (e.g. indexedDB.databases is unsupported)
 */
async function databaseExists(): Promise<boolean | null> {
  try {
    if (typeof indexedDB.databases !== 'function') return null;
    const databases = await indexedDB.databases();
    return databases.some((d) => d.name === DB_NAME);
  } catch {
    return null;
  }
}
