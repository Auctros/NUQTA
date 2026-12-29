import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JournalAssetRecord, JournalDocument, JournalFolder } from '../types';
import { useNuqtaStore } from '../store/nuqtaStore';
import type { JournalImportSummary } from '../store/nuqtaStore';
import { NuqtaIcon, type IconName } from './NuqtaIcon';
import { Modal, dialogs, feedback } from './ui';
import { useCreateIntent } from './ui/CreateMenu';
import { useLocalToday } from '../lib/useLocalToday';
import { useWorkspaceTabGuard } from '../lib/workspaceTabGuards';
import { JournalEditorPane, type PaneSaveState } from './journal/JournalEditorPane';
import { JournalExplorer } from './journal/JournalExplorer';
import { JournalRightPanel } from './journal/JournalRightPanel';
import {
  JournalAttachmentsModal,
  JournalImportModal
} from './journal/JournalModals';
import {
  buildJournalResolver,
  documentExtension,
  downloadTextFile,
  extractAssetRefs,
  findDailyNote,
  addDaysToDateKey,
  type WikiResolution
} from '../lib/journal/model';
import {
  extractSourceOutline,
  parseFrontmatter,
  setFrontmatterField,
  type JournalOutlineItem
} from '../lib/journal/markdown';
import {
  createJournalAssetFromFile,
  getJournalAsset,
  saveJournalAsset,
  useJournalAssetsVersion
} from '../lib/journal/assets';
import {
  classifyImportFile,
  collectDroppedEntries,
  isFileDrag,
  type JournalImportCandidate
} from '../lib/journal/importer';
import {
  checkExternalFileChanged,
  externalFsUnsupportedReason,
  getExternalHandle,
  isExternalFilePickerSupported,
  isExternalFsSupported,
  listVaultMarkdownFiles,
  pickExternalMarkdownFiles,
  pickVaultDirectory,
  readExternalFile,
  registerExternalHandle,
  writeExternalFile
} from '../lib/journal/externalFs';
import {
  readJournalDrafts,
  readJournalPrefs,
  writeJournalDrafts,
  writeJournalPrefs,
  type JournalDirectionPref,
  type JournalMode,
  type JournalPrefs
} from '../lib/journal/prefs';

interface DraftEntry {
  content: string;
  baseUpdatedAt: string;
  recovered?: boolean;
}

interface SaveStateEntry {
  state: PaneSaveState;
  code?: 'write_failed' | 'not_found';
}

interface JumpRequest {
  index: number;
  line: number;
  nonce: number;
}

type ExternalStatus = 'changed' | 'permission' | 'missing' | 'unlinked';

const TAB_DRAG_MIME = 'application/x-nuqta-journal-tab';
const EXTERNAL_SINGLE_VAULT = 'External files';
const MAX_CLOSED_TABS = 20;

function sortDocList(list: JournalDocument[]): JournalDocument[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function sanitizeFilename(title: string): string {
  const base = title.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'note';
  return base.slice(0, 120);
}

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

function firstLinePreview(content: string): string {
  return content
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, 80) || '';
}

export const JournalView: React.FC = () => {
  const profile = useNuqtaStore((state) => state.profile);
  const docs = useNuqtaStore((state) => state.journalDocuments);
  const folders = useNuqtaStore((state) => state.journalFolders);
  const isAr = profile.language === 'ar';
  const todayKey = useLocalToday();
  const t = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);

  const [prefs, setPrefsState] = useState<JournalPrefs>(() => readJournalPrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const patchPrefs = useCallback((patch: Partial<JournalPrefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      prefsRef.current = next;
      return next;
    });
  }, []);
  useEffect(() => {
    writeJournalPrefs(prefs);
  }, [prefs]);

  const [drafts, setDraftsState] = useState<Record<string, DraftEntry>>({});
  const draftsRef = useRef(drafts);
  const commitDrafts = useCallback((next: Record<string, DraftEntry>) => {
    draftsRef.current = next;
    setDraftsState(next);
  }, []);

  const [saveStates, setSaveStates] = useState<Record<string, SaveStateEntry>>({});
  const [conflicts, setConflicts] = useState<Record<string, { serverUpdatedAt: string }>>({});
  const [externalStatus, setExternalStatus] = useState<Record<string, ExternalStatus>>({});
  const [previewOutline, setPreviewOutline] = useState<JournalOutlineItem[] | null>(null);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState(-1);
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);

  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
  const [writingToolsOpen, setWritingToolsOpen] = useState(false);
  const writingToolsTriggerRef = useRef<HTMLButtonElement>(null);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches
  );
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMobileExplorerOpen(false);
      if (!mq.matches) setMobileRightOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    setMobileRightOpen(false);
    setWritingToolsOpen(false);
  }, [prefs.activeDocId]);
  useEffect(() => {
    if (!writingToolsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest('.jv-writing-prefs')) setWritingToolsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown as EventListener, true);
    return () => document.removeEventListener('pointerdown', onPointerDown as EventListener, true);
  }, [writingToolsOpen]);
  const [importOpen, setImportOpen] = useState(false);
  const [importCandidates, setImportCandidates] = useState<JournalImportCandidate[]>([]);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateDraft, setTemplateDraft] = useState(prefs.dailyTemplate);
  const [assetPreviewId, setAssetPreviewId] = useState<string | null>(null);
  const [externalBusy, setExternalBusy] = useState(false);
  const [dropOverlay, setDropOverlay] = useState<{ count: number; invalid: boolean } | null>(null);
  const dragDepthRef = useRef(0);
  const assetsVersion = useJournalAssetsVersion();

  /* ------------------------------------------------------------- derived docs */
  const docById = useMemo(() => new Map(docs.map((doc) => [doc.id, doc])), [docs]);

  const openTabs = useMemo(
    () =>
      prefs.openTabIds
        .map((id) => docById.get(id))
        .filter((doc): doc is JournalDocument => doc !== undefined && !doc.deletedAt),
    [prefs.openTabIds, docById]
  );

  const activeDoc = prefs.activeDocId ? docById.get(prefs.activeDocId) ?? null : null;
  const activeDocLive = activeDoc && !activeDoc.deletedAt ? activeDoc : null;
  const splitDoc = prefs.splitDocId && prefs.splitDocId !== prefs.activeDocId ? docById.get(prefs.splitDocId) ?? null : null;
  const splitDocLive = splitDoc && !splitDoc.deletedAt ? splitDoc : null;

  const resolver = useMemo(() => buildJournalResolver(docs), [docs]);

  /* ------------------------------------------------------------ recovery + prune */
  const recoveryRan = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (recoveryRan.current) return;
      recoveryRan.current = true;
      const stored = readJournalDrafts();
      const currentDocs = useNuqtaStore.getState().journalDocuments;
      const nextDrafts: Record<string, DraftEntry> = { ...draftsRef.current };
      let changed = false;
      for (const [docId, entry] of Object.entries(stored)) {
        const doc = currentDocs.find((item) => item.id === docId && !item.deletedAt);
        if (!doc) continue;
        if (entry.content === doc.content) continue;
        if (nextDrafts[docId]) continue;
        nextDrafts[docId] = { content: entry.content, baseUpdatedAt: doc.updatedAt, recovered: true };
        changed = true;
      }
      if (changed) commitDrafts(nextDrafts);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [commitDrafts]);

  // Persist drafts (debounced) for refresh recovery; flush synchronously on unmount.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const map: Record<string, { content: string; savedAt: string }> = {};
      const now = new Date().toISOString();
      for (const [id, entry] of Object.entries(draftsRef.current)) {
        map[id] = { content: entry.content, savedAt: now };
      }
      writeJournalDrafts(map);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [drafts]);

  useEffect(() => {
    const flush = () => {
      const map: Record<string, { content: string; savedAt: string }> = {};
      const now = new Date().toISOString();
      for (const [id, entry] of Object.entries(draftsRef.current)) {
        map[id] = { content: entry.content, savedAt: now };
      }
      writeJournalDrafts(map);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // Drop ids that no longer point at live documents (pruned after store initialises).
  useEffect(() => {
    const state = useNuqtaStore.getState();
    // JournalView can mount one commit before the store's journal slice is
    // populated. Pruning then would forget the tab the person just left open.
    if (state.journalDocuments.length === 0) return;
    const live = new Map(state.journalDocuments.filter((doc) => !doc.deletedAt).map((doc) => [doc.id, doc]));
    setPrefsState((prev) => {
      const openTabIds = prev.openTabIds.filter((id) => live.has(id));
      const activeDocId = prev.activeDocId && live.has(prev.activeDocId) ? prev.activeDocId : openTabIds[0] ?? null;
      const splitDocId = prev.splitDocId && live.has(prev.splitDocId) && prev.splitDocId !== activeDocId ? prev.splitDocId : null;
      const closedTabIds = prev.closedTabIds.filter((id) => live.has(id));
      if (
        openTabIds.length === prev.openTabIds.length &&
        activeDocId === prev.activeDocId &&
        splitDocId === prev.splitDocId &&
        closedTabIds.length === prev.closedTabIds.length
      ) {
        return prev;
      }
      const next = { ...prev, openTabIds, activeDocId, splitDocId, closedTabIds };
      prefsRef.current = next;
      return next;
    });
    // Keep drafts only for live docs.
    const draftIds = Object.keys(draftsRef.current);
    if (draftIds.length > 0) {
      const next: Record<string, DraftEntry> = {};
      let changed = false;
      for (const id of draftIds) {
        if (live.has(id)) next[id] = draftsRef.current[id];
        else changed = true;
      }
      if (changed) commitDrafts(next);
    }
  }, [docs, commitDrafts]);

  useEffect(() => {
    setPreviewOutline(null);
    setActiveHeadingIndex(-1);
  }, [prefs.activeDocId]);

  /* --------------------------------------------------------------- saving */
  const flushTimer = useRef<number | null>(null);

  const saveOne = useCallback(
    async (docId: string, force = false): Promise<boolean> => {
      const state = useNuqtaStore.getState();
      const doc = state.journalDocuments.find((item) => item.id === docId);
      const draft = draftsRef.current[docId];
      if (!doc) {
        if (draft) commitDrafts(omitKey(draftsRef.current, docId));
        return false;
      }
      if (!draft || draft.content === doc.content) {
        if (draft) commitDrafts(omitKey(draftsRef.current, docId));
        setSaveStates((prev) => ({ ...prev, [docId]: { state: 'saved' } }));
        return true;
      }
      const snapshot = draft.content;
      const base = draft.baseUpdatedAt || doc.updatedAt;
      setSaveStates((prev) => ({ ...prev, [docId]: { state: 'saving' } }));
      const result = state.saveJournalDocumentContent(docId, snapshot, force ? undefined : { expectedUpdatedAt: base });
      if (result.ok) {
        const current = draftsRef.current[docId];
        const nextDrafts = { ...draftsRef.current };
        if (!current || current.content === snapshot) {
          delete nextDrafts[docId];
        } else {
          nextDrafts[docId] = {
            ...current,
            baseUpdatedAt: result.updatedAt || new Date().toISOString(),
            recovered: false
          };
        }
        commitDrafts(nextDrafts);
        setSaveStates((prev) => ({ ...prev, [docId]: { state: 'saved' } }));
        setConflicts((prev) => omitKey(prev, docId));
        return true;
      }
      if (result.conflict) {
        setConflicts((prev) => ({ ...prev, [docId]: { serverUpdatedAt: result.updatedAt || '' } }));
        setSaveStates((prev) => ({ ...prev, [docId]: { state: 'dirty' } }));
        return false;
      }
      setSaveStates((prev) => ({
        ...prev,
        [docId]: { state: 'error', code: result.error === 'not_found' ? 'not_found' : 'write_failed' }
      }));
      return false;
    },
    [commitDrafts]
  );

  const scheduleFlush = useCallback(() => {
    if (flushTimer.current) window.clearTimeout(flushTimer.current);
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = null;
      const ids = Object.keys(draftsRef.current).filter((id) => !draftsRef.current[id]?.recovered);
      for (const id of ids) void saveOne(id);
    }, 900);
  }, [saveOne]);

  useEffect(
    () => () => {
      if (flushTimer.current) window.clearTimeout(flushTimer.current);
    },
    []
  );

  const saveAll = useCallback(
    async (includeRecovered: boolean) => {
      if (flushTimer.current) {
        window.clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      const ids = Object.keys(draftsRef.current).filter(
        (id) => includeRecovered || !draftsRef.current[id]?.recovered
      );
      for (const id of ids) await saveOne(id);
    },
    [saveOne]
  );

  const handleContentChange = useCallback(
    (docId: string, content: string) => {
      const doc = useNuqtaStore.getState().journalDocuments.find((item) => item.id === docId);
      if (!doc) return;
      const next = { ...draftsRef.current };
      if (content === doc.content) {
        delete next[docId];
      } else {
        const prior = next[docId];
        next[docId] = {
          content,
          baseUpdatedAt: prior?.baseUpdatedAt && prior.baseUpdatedAt === doc.updatedAt ? prior.baseUpdatedAt : prior && prior.baseUpdatedAt !== doc.updatedAt ? prior.baseUpdatedAt : doc.updatedAt,
          recovered: false
        };
      }
      commitDrafts(next);
      setSaveStates((prev) => {
        const current = prev[docId];
        if (!current) return prev;
        if (current.state === 'saved' || current.state === 'saving') return { ...prev, [docId]: { state: 'dirty' } };
        return prev;
      });
      scheduleFlush();
    },
    [commitDrafts, scheduleFlush]
  );

  const handleSaveNow = useCallback(
    (docId: string) => {
      if (flushTimer.current) {
        window.clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      void saveOne(docId);
    },
    [saveOne]
  );

  /* -------------------------------------------------------------- prefs / tabs */
  const checkExternalDoc = useCallback((docId: string) => {
    const doc = useNuqtaStore.getState().journalDocuments.find((item) => item.id === docId);
    const meta = doc?.externalFileMetadata;
    if (!meta) return;
    if (!getExternalHandle(docId)) {
      setExternalStatus((prev) => ({ ...prev, [docId]: 'unlinked' }));
      return;
    }
    void checkExternalFileChanged(docId, meta.lastSyncedHash).then((status) => {
      setExternalStatus((prev) => {
        const current = useNuqtaStore.getState().journalDocuments.find((item) => item.id === docId);
        if (!current?.externalFileMetadata) return omitKey(prev, docId);
        if (status === 'unchanged') return omitKey(prev, docId);
        return { ...prev, [docId]: status };
      });
    });
  }, []);

  const openDoc = useCallback(
    (id: string, options?: { split?: boolean }) => {
      const state = useNuqtaStore.getState();
      const doc = state.journalDocuments.find((item) => item.id === id && !item.deletedAt);
      if (!doc) return;
      setMobileExplorerOpen(false);
      setMobileRightOpen(false);
      if (options?.split) {
        setPrefsState((prev) => {
          const next = {
            ...prev,
            splitDocId: id === prev.activeDocId ? prev.splitDocId : id,
            rightPanelOpen: window.innerWidth < 1600 ? false : prev.rightPanelOpen
          };
          prefsRef.current = next;
          return next;
        });
        checkExternalDoc(id);
        return;
      }
      setPrefsState((prev) => {
        let next: JournalPrefs;
        if (prev.splitDocId === id && prev.activeDocId && prev.activeDocId !== id) {
          const openTabIds = prev.openTabIds.includes(id) ? prev.openTabIds : [...prev.openTabIds, id];
          next = {
            ...prev,
            openTabIds,
            activeDocId: id,
            splitDocId: prev.activeDocId,
            closedTabIds: prev.closedTabIds.filter((tabId) => tabId !== id)
          };
        } else {
          const openTabIds = prev.openTabIds.includes(id) ? prev.openTabIds : [...prev.openTabIds, id];
          next = {
            ...prev,
            openTabIds,
            activeDocId: id,
            closedTabIds: prev.closedTabIds.filter((tabId) => tabId !== id)
          };
        }
        prefsRef.current = next;
        return next;
      });
      checkExternalDoc(id);
    },
    [checkExternalDoc]
  );

  const closeTab = useCallback(
    async (id: string) => {
      if (draftsRef.current[id]) {
        const saved = await saveOne(id);
        if (!saved) {
          const discard = await dialogs.confirm({
            title: t('Close with unsaved changes?', 'إغلاق مع تغييرات غير محفوظة؟'),
            description: t(
              'This note has changes that could not be saved. Closing the tab discards the draft.',
              'تحتوي هذه الملاحظة على تغييرات تعذّر حفظها. إغلاق التبويب يتجاهل المسودة.'
            ),
            confirmLabel: t('Discard and close', 'تجاهل وإغلاق'),
            cancelLabel: t('Keep editing', 'متابعة التحرير'),
            tone: 'danger'
          });
          if (!discard) return;
          commitDrafts(omitKey(draftsRef.current, id));
        }
      }
      setPrefsState((prev) => {
        const index = prev.openTabIds.indexOf(id);
        const openTabIds = prev.openTabIds.filter((tabId) => tabId !== id);
        let activeDocId = prev.activeDocId;
        if (activeDocId === id) {
          activeDocId = openTabIds[Math.min(index, openTabIds.length - 1)] ?? null;
        }
        const splitDocId = prev.splitDocId === id ? null : prev.splitDocId;
        const closedTabIds = [id, ...prev.closedTabIds.filter((tabId) => tabId !== id)].slice(0, MAX_CLOSED_TABS);
        const next = { ...prev, openTabIds, activeDocId, splitDocId, closedTabIds };
        prefsRef.current = next;
        return next;
      });
      setSaveStates((prev) => omitKey(prev, id));
      setConflicts((prev) => omitKey(prev, id));
    },
    [commitDrafts, saveOne, t]
  );

  const reopenClosedTab = useCallback(() => {
    const state = useNuqtaStore.getState();
    const stack = prefsRef.current.closedTabIds;
    for (const id of stack) {
      const doc = state.journalDocuments.find((item) => item.id === id && !item.deletedAt);
      if (doc) {
        openDoc(id);
        return;
      }
    }
    feedback.info(t('No recently closed notes to reopen.', 'لا توجد ملاحظات مغلقة حديثاً لإعادة فتحها.'));
  }, [openDoc, t]);

  const reorderTabs = useCallback((dragId: string, targetId: string) => {
    if (dragId === targetId) return;
    setPrefsState((prev) => {
      const ids = [...prev.openTabIds];
      const from = ids.indexOf(dragId);
      const to = ids.indexOf(targetId);
      if (from === -1 || to === -1) return prev;
      ids.splice(from, 1);
      ids.splice(to, 0, dragId);
      const next = { ...prev, openTabIds: ids };
      prefsRef.current = next;
      return next;
    });
  }, []);

  const closeSplit = useCallback(() => patchPrefs({ splitDocId: null }), [patchPrefs]);

  /* --------------------------------------------------------------- documents */
  const createDoc = useCallback(
    (folderId: string | null = null) => {
      const state = useNuqtaStore.getState();
      const doc = state.createJournalDocument({ folderId: folderId ?? null });
      if (folderId) {
        patchPrefs({ expandedFolders: [...new Set([...prefsRef.current.expandedFolders, folderId])] });
      }
      openDoc(doc.id);
    },
    [openDoc, patchPrefs]
  );

  useCreateIntent(
    'journal',
    useCallback(() => createDoc(null), [createDoc])
  );

  const renameDoc = useCallback(
    async (doc: JournalDocument) => {
      const nextTitle = await dialogs.prompt({
        title: t('Rename note', 'إعادة تسمية الملاحظة'),
        description: t(
          'Wiki links pointing to this note are updated automatically.',
          'تُحدَّث الروابط الداخلية التي تشير إلى هذه الملاحظة تلقائياً.'
        ),
        inputLabel: t('Note title', 'عنوان الملاحظة'),
        initialValue: doc.title,
        confirmLabel: t('Rename', 'إعادة تسمية'),
        cancelLabel: t('Cancel', 'إلغاء'),
        maxLength: 160
      });
      if (nextTitle === null) return;
      const trimmed = nextTitle.trim();
      if (!trimmed || trimmed === doc.title) return;
      const ok = useNuqtaStore.getState().renameJournalDocument(doc.id, trimmed);
      if (!ok) {
        feedback.error(t('Could not rename the note.', 'تعذّرت إعادة تسمية الملاحظة.'));
        return;
      }
      const latest = useNuqtaStore.getState().journalDocuments.find((item) => item.id === doc.id);
      if (latest) {
        const pending = draftsRef.current[doc.id];
        if (pending) {
          const hasTitleField = Object.prototype.hasOwnProperty.call(parseFrontmatter(pending.content).data, 'title');
          const content = hasTitleField ? setFrontmatterField(pending.content, 'title', latest.title) : pending.content;
          commitDrafts({ ...draftsRef.current, [doc.id]: { ...pending, content, baseUpdatedAt: latest.updatedAt } });
        }
      }
      feedback.success(t(`Renamed to “${latest?.title || trimmed}”`, `أُعيدت التسمية إلى «${latest?.title || trimmed}»`));
    },
    [commitDrafts, t]
  );

  const renameFolder = useCallback(
    async (folder: JournalFolder) => {
      const name = await dialogs.prompt({
        title: t('Rename folder', 'إعادة تسمية المجلد'),
        inputLabel: t('Folder name', 'اسم المجلد'),
        initialValue: folder.name,
        confirmLabel: t('Rename', 'إعادة تسمية'),
        cancelLabel: t('Cancel', 'إلغاء'),
        maxLength: 80
      });
      if (name === null) return;
      const trimmed = name.trim();
      if (!trimmed || trimmed === folder.name) return;
      if (!useNuqtaStore.getState().renameJournalFolder(folder.id, trimmed)) {
        feedback.error(t('Could not rename the folder.', 'تعذّرت إعادة تسمية المجلد.'));
      }
    },
    [t]
  );

  const createFolder = useCallback(
    async (parentId: string | null) => {
      const name = await dialogs.prompt({
        title: t('New folder', 'مجلد جديد'),
        inputLabel: t('Folder name', 'اسم المجلد'),
        initialValue: t('New folder', 'مجلد جديد'),
        confirmLabel: t('Create folder', 'إنشاء المجلد'),
        cancelLabel: t('Cancel', 'إلغاء'),
        maxLength: 80
      });
      if (name === null) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      const state = useNuqtaStore.getState();
      const folder = state.createJournalFolder(trimmed, parentId);
      if (!folder) {
        feedback.error(t('Could not create the folder.', 'تعذّر إنشاء المجلد.'));
        return;
      }
      const expanded = new Set(prefsRef.current.expandedFolders);
      if (parentId) expanded.add(parentId);
      expanded.add(folder.id);
      patchPrefs({ expandedFolders: [...expanded] });
      feedback.success(t(`Created folder “${folder.name}”`, `أُنشئ المجلد «${folder.name}»`));
    },
    [patchPrefs, t]
  );

  const deleteFolder = useCallback(
    async (folder: JournalFolder) => {
      const ok = await dialogs.confirm({
        title: t(`Delete folder “${folder.name}”?`, `حذف المجلد «${folder.name}»؟`),
        description: t(
          'Notes inside are kept and moved to the parent folder. Subfolders move up one level.',
          'تُحفظ الملاحظات بداخله وتُنقل إلى المجلد الأب. تُنقل المجلدات الفرعية مستوى واحداً للأعلى.'
        ),
        confirmLabel: t('Delete folder', 'حذف المجلد'),
        cancelLabel: t('Cancel', 'إلغاء'),
        tone: 'danger'
      });
      if (!ok) return;
      if (useNuqtaStore.getState().deleteJournalFolder(folder.id)) {
        feedback.success(t('Folder deleted', 'حُذف المجلد'));
      } else {
        feedback.error(t('Could not delete the folder.', 'تعذّر حذف المجلد.'));
      }
    },
    [t]
  );

  const deleteDoc = useCallback(
    async (doc: JournalDocument) => {
      if (draftsRef.current[doc.id]) await saveOne(doc.id);
      const ok = await dialogs.confirm({
        title: t(`Move “${doc.title}” to trash?`, `نقل «${doc.title}» إلى المهملات؟`),
        description: t(
          'The note can be restored from Trash later. You can also undo from the toast.',
          'يمكن استعادة الملاحظة من المهملات لاحقاً، أو التراجع من الإشعار.'
        ),
        confirmLabel: t('Move to trash', 'نقل إلى المهملات'),
        cancelLabel: t('Cancel', 'إلغاء'),
        tone: 'danger'
      });
      if (!ok) return;
      const state = useNuqtaStore.getState();
      if (!state.trashJournalDocument(doc.id)) {
        feedback.error(t('Could not move the note to trash.', 'تعذّر نقل الملاحظة إلى المهملات.'));
        return;
      }
      // Remove the trashed note from open tabs.
      setPrefsState((prev) => {
        const openTabIds = prev.openTabIds.filter((id) => id !== doc.id);
        const activeDocId = prev.activeDocId === doc.id ? openTabIds[openTabIds.length - 1] ?? null : prev.activeDocId;
        const splitDocId = prev.splitDocId === doc.id ? null : prev.splitDocId;
        const next = { ...prev, openTabIds, activeDocId, splitDocId };
        prefsRef.current = next;
        return next;
      });
      feedback.success(t(`“${doc.title}” moved to trash`, `نُقلت «${doc.title}» إلى المهملات`), {
        action: {
          label: t('Undo', 'تراجع'),
          onClick: () => {
            if (useNuqtaStore.getState().restoreJournalDocument(doc.id)) {
              feedback.success(t('Note restored', 'استُعيدت الملاحظة'));
            }
          }
        }
      });
    },
    [saveOne, t]
  );

  const restoreDoc = useCallback(
    (doc: JournalDocument) => {
      if (useNuqtaStore.getState().restoreJournalDocument(doc.id)) {
        feedback.success(t(`Restored “${doc.title}”`, `استُعيدت «${doc.title}»`));
        openDoc(doc.id);
      } else {
        feedback.error(t('Could not restore the note.', 'تعذّرت استعادة الملاحظة.'));
      }
    },
    [openDoc, t]
  );

  const purgeDoc = useCallback(
    async (doc: JournalDocument) => {
      const ok = await dialogs.confirm({
        title: t(`Delete “${doc.title}” forever?`, `حذف «${doc.title}» نهائياً؟`),
        description: t(
          'This permanently removes the note from this device and cannot be undone.',
          'سيؤدي هذا إلى إزالة الملاحظة نهائياً من هذا الجهاز ولا يمكن التراجع.'
        ),
        confirmLabel: t('Delete forever', 'حذف نهائي'),
        cancelLabel: t('Cancel', 'إلغاء'),
        tone: 'danger'
      });
      if (!ok) return;
      if (useNuqtaStore.getState().purgeJournalDocument(doc.id)) {
        commitDrafts(omitKey(draftsRef.current, doc.id));
        feedback.success(t('Note permanently deleted', 'حُذفت الملاحظة نهائياً'));
      } else {
        feedback.error(t('Could not delete the note.', 'تعذّر حذف الملاحظة.'));
      }
    },
    [commitDrafts, t]
  );

  const emptyTrash = useCallback(async () => {
    const count = useNuqtaStore.getState().journalDocuments.filter((doc) => doc.deletedAt).length;
    if (count === 0) return;
    const ok = await dialogs.confirm({
      title: t(`Empty trash (${count})?`, `إفراغ المهملات (${count})؟`),
      description: t(
        'All notes in Trash are permanently removed from this device.',
        'ستُحذف كل الملاحظات الموجودة في المهملات نهائياً من هذا الجهاز.'
      ),
      confirmLabel: t('Empty trash', 'إفراغ المهملات'),
      cancelLabel: t('Cancel', 'إلغاء'),
      tone: 'danger'
    });
    if (!ok) return;
    const trashed = useNuqtaStore.getState().journalDocuments.filter((doc) => doc.deletedAt);
    if (useNuqtaStore.getState().emptyJournalTrash()) {
      const next = { ...draftsRef.current };
      for (const doc of trashed) delete next[doc.id];
      commitDrafts(next);
      feedback.success(t('Trash emptied', 'أُفرغت المهملات'));
    }
  }, [commitDrafts, t]);

  const moveDoc = useCallback(
    (docId: string, folderId: string | null) => {
      const ok = useNuqtaStore.getState().moveJournalDocument(docId, folderId);
      if (!ok) {
        feedback.error(t('Could not move the note.', 'تعذّر نقل الملاحظة.'));
        return;
      }
      if (folderId) {
        setPrefsState((prev) => {
          if (prev.expandedFolders.includes(folderId)) return prev;
          const next = { ...prev, expandedFolders: [...prev.expandedFolders, folderId] };
          prefsRef.current = next;
          return next;
        });
      }
    },
    [t]
  );

  const moveFolder = useCallback(
    (folderId: string, parentId: string | null) => {
      if (!useNuqtaStore.getState().moveJournalFolder(folderId, parentId)) {
        feedback.warning(
          t('A folder cannot be moved inside itself.', 'لا يمكن نقل المجلد داخل نفسه.')
        );
        return;
      }
      if (parentId) {
        setPrefsState((prev) => {
          if (prev.expandedFolders.includes(parentId)) return prev;
          const next = { ...prev, expandedFolders: [...prev.expandedFolders, parentId] };
          prefsRef.current = next;
          return next;
        });
      }
    },
    [t]
  );

  const dropDocOnDoc = useCallback(
    (dragId: string, targetId: string, position: 'before' | 'after') => {
      const state = useNuqtaStore.getState();
      const dragDoc = state.journalDocuments.find((doc) => doc.id === dragId);
      const targetDoc = state.journalDocuments.find((doc) => doc.id === targetId);
      if (!dragDoc || !targetDoc || dragDoc.id === targetDoc.id) return;
      const targetFolder = targetDoc.folderId && state.journalFolders.some((f) => f.id === targetDoc.folderId)
        ? targetDoc.folderId
        : null;
      if (dragDoc.folderId !== targetFolder) {
        if (!state.moveJournalDocument(dragId, targetFolder)) {
          feedback.error(t('Could not move the note.', 'تعذّر نقل الملاحظة.'));
          return;
        }
      }
      const latest = useNuqtaStore.getState().journalDocuments;
      const siblings = sortDocList(
        latest.filter((doc) => !doc.deletedAt && (doc.folderId ?? null) === targetFolder)
      );
      const ordered = siblings.map((doc) => doc.id).filter((id) => id !== dragId);
      const targetIndex = ordered.indexOf(targetId);
      if (targetIndex === -1) return;
      ordered.splice(position === 'after' ? targetIndex + 1 : targetIndex, 0, dragId);
      useNuqtaStore.getState().reorderJournalDocuments(ordered);
      if (targetFolder) {
        setPrefsState((prev) => {
          if (prev.expandedFolders.includes(targetFolder)) return prev;
          const next = { ...prev, expandedFolders: [...prev.expandedFolders, targetFolder] };
          prefsRef.current = next;
          return next;
        });
      }
    },
    [t]
  );

  const updateMeta = useCallback(
    (docId: string, patch: Partial<Pick<JournalDocument, 'favorite' | 'pinned' | 'direction'>>) => {
      useNuqtaStore.getState().updateJournalDocumentMeta(docId, patch);
    },
    []
  );

  const exportDoc = useCallback(
    (doc: JournalDocument) => {
      const content = draftsRef.current[doc.id]?.content ?? doc.content;
      const filename = `${sanitizeFilename(doc.title)}${documentExtension(doc)}`;
      downloadTextFile(
        filename,
        content,
        doc.contentType === 'text' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8'
      );
      feedback.success(t(`Exported ${filename}`, `صُدّر ${filename}`));
    },
    [t]
  );

  const handleTitleCommit = useCallback(
    (docId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const state = useNuqtaStore.getState();
      const doc = state.journalDocuments.find((item) => item.id === docId);
      if (!doc || doc.title === trimmed) return;
      const ok = state.renameJournalDocument(docId, trimmed);
      if (!ok) {
        feedback.error(t('Could not rename the note.', 'تعذّرت إعادة تسمية الملاحظة.'));
        return;
      }
      const latest = useNuqtaStore.getState().journalDocuments.find((item) => item.id === docId);
      if (latest) {
        const pending = draftsRef.current[docId];
        if (pending) {
          const hasTitleField = Object.prototype.hasOwnProperty.call(parseFrontmatter(pending.content).data, 'title');
          const content = hasTitleField ? setFrontmatterField(pending.content, 'title', latest.title) : pending.content;
          commitDrafts({ ...draftsRef.current, [docId]: { ...pending, content, baseUpdatedAt: latest.updatedAt } });
        }
      }
    },
    [commitDrafts, t]
  );

  const setFrontmatterFieldForDoc = useCallback(
    (docId: string, key: string, value: unknown) => {
      const state = useNuqtaStore.getState();
      const doc = state.journalDocuments.find((item) => item.id === docId);
      if (!doc) return;
      const pending = draftsRef.current[docId];
      if (pending) {
        const nextContent = setFrontmatterField(pending.content, key, value);
        if (nextContent === pending.content) return;
        const next = { ...draftsRef.current, [docId]: { ...pending, content: nextContent, recovered: false } };
        commitDrafts(next);
        void saveOne(docId);
        return;
      }
      if (!state.setJournalDocumentFrontmatter(docId, key, value)) {
        feedback.error(t('Could not update the property.', 'تعذّر تحديث الخاصية.'));
      }
    },
    [commitDrafts, saveOne, t]
  );

  /* ------------------------------------------------------------------ daily */
  const openDaily = useCallback(
    (dateKey: string) => {
      const state = useNuqtaStore.getState();
      let doc = findDailyNote(state.journalDocuments, dateKey);
      if (!doc) {
        doc = state.saveDailyNote(dateKey, prefsRef.current.dailyTemplate);
      }
      if (doc) openDoc(doc.id);
    },
    [openDoc]
  );

  /* ----------------------------------------------------------------- wiki */
  const createLinkedNote = useCallback((title: string): string => {
    const state = useNuqtaStore.getState();
    const doc = state.createJournalDocument({ title: title.trim() || 'Untitled' });
    return doc.title;
  }, []);

  const handleWikiLinkClick = useCallback(
    async (target: string, resolution: WikiResolution) => {
      if (resolution.status === 'resolved') {
        openDoc(resolution.id);
        return;
      }
      if (resolution.status === 'ambiguous') {
        await dialogs.alert({
          title: t(`Multiple notes match “${target}”`, `عدة ملاحظات تطابق «${target}»`),
          description: t(
            'More than one note has this title or alias. Rename the notes or link using the full unique title.',
            'توجد أكثر من ملاحظة بهذا العنوان أو الاسم المستعار. أعد تسمية الملاحظات أو استخدم العنوان الكامل الفريد في الرابط.'
          ),
          confirmLabel: t('OK', 'حسناً')
        });
        return;
      }
      const create = await dialogs.confirm({
        title: t(`Create “${target}”?`, `إنشاء «${target}»؟`),
        description: t(
          'No note with this name exists yet. Create it now and open it?',
          'لا توجد ملاحظة بهذا الاسم بعد. هل تريد إنشاؤها وفتحها الآن؟'
        ),
        confirmLabel: t('Create note', 'إنشاء ملاحظة'),
        cancelLabel: t('Cancel', 'إلغاء')
      });
      if (!create) return;
      const state = useNuqtaStore.getState();
      const doc = state.createJournalDocument({ title: target.trim() || 'Untitled' });
      openDoc(doc.id);
    },
    [openDoc, t]
  );

  /* ----------------------------------------------------------- attachments */
  const createAsset = useCallback(
    async (file: File): Promise<{ asset?: JournalAssetRecord; error?: string }> => {
      const result = await createJournalAssetFromFile(file);
      if (!result.asset) return { error: result.error };
      const saved = await saveJournalAsset(result.asset);
      if (!saved) {
        feedback.warning(
          t(
            'The attachment is available for this session but could not be stored in IndexedDB.',
            'المرفق متاح لهذه الجلسة لكن تعذّر تخزينه في IndexedDB.'
          )
        );
      }
      return { asset: result.asset };
    },
    [t]
  );

  const openAsset = useCallback((assetId: string) => {
    setAssetPreviewId(assetId);
  }, []);

  const insertAssetIntoActive = useCallback(
    (asset: JournalAssetRecord) => {
      const doc = activeDocLive;
      if (!doc) return;
      const snippet = asset.kind === 'image'
        ? `![${asset.name.replace(/[[\]]/g, '')}](nuqta-asset://${asset.id})`
        : `[${asset.name.replace(/[[\]]/g, '')}](nuqta-asset://${asset.id})`;
      const current = draftsRef.current[doc.id]?.content ?? doc.content;
      const nextContent = `${current}${current.endsWith('\n') || current.length === 0 ? '' : '\n\n'}${snippet}\n`;
      handleContentChange(doc.id, nextContent);
      void saveOne(doc.id);
      setAttachmentsOpen(false);
      feedback.success(t('Attachment inserted into the note', 'أُدرج المرفق في الملاحظة'));
    },
    [activeDocLive, handleContentChange, saveOne, t]
  );

  /* --------------------------------------------------------------- import */
  const openImportWith = useCallback((candidates: JournalImportCandidate[]) => {
    setImportCandidates(candidates);
    setImportOpen(true);
  }, []);

  const handleImportFinished = useCallback(
    (summary: JournalImportSummary) => {
      if (summary.imported.length > 0) {
        const state = useNuqtaStore.getState();
        const docsNow = state.journalDocuments;
        const expanded = new Set(prefsRef.current.expandedFolders);
        for (const item of summary.imported) {
          const doc = docsNow.find((d) => d.id === item.docId);
          if (doc?.folderId) expanded.add(doc.folderId);
        }
        patchPrefs({ expandedFolders: [...expanded] });
        openDoc(summary.imported[0].docId);
      }
    },
    [openDoc, patchPrefs]
  );

  const runImport = useCallback(
    async (
      candidates: JournalImportCandidate[],
      options: {
        conflictPolicy: 'copy' | 'skip';
        signal: AbortSignal;
        onProgress: (done: number, total: number) => void;
      }
    ): Promise<JournalImportSummary> => {
      return useNuqtaStore.getState().importJournalFiles(candidates, {
        conflictPolicy: options.conflictPolicy,
        signal: options.signal,
        onProgress: options.onProgress,
        folderId: null
      });
    },
    []
  );

  /* ----------------------------------------------------- page-level drag & drop */
  const resetDropOverlay = useCallback(() => {
    dragDepthRef.current = 0;
    setDropOverlay(null);
  }, []);

  const handlePageDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    const items = Array.from(event.dataTransfer?.items || []);
    const count = items.length || event.dataTransfer?.files?.length || 1;
    const invalid =
      items.length > 0 &&
      items.every((item) => {
        const type = (item.type || '').toLowerCase();
        return type !== '' && !type.startsWith('text/') && type !== 'application/pdf';
      });
    setDropOverlay({ count, invalid });
  };

  const handlePageDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handlePageDragLeave = () => {
    if (dragDepthRef.current <= 0) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropOverlay(null);
  };

  const handlePageDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    resetDropOverlay();
    try {
      const candidates = await collectDroppedEntries(event.dataTransfer);
      if (candidates.length === 0) {
        feedback.info(t('No files were found in the drop.', 'لم يُعثر على ملفات في الإفلات.'));
        return;
      }
      openImportWith(candidates);
    } catch {
      feedback.error(t('Could not read the dropped files.', 'تعذّرت قراءة الملفات المُسقطة.'));
    }
  };

  /* ------------------------------------------------------------- external fs */
  const openExternalVault = useCallback(async () => {
    if (!isExternalFsSupported()) {
      await dialogs.alert({
        title: t('Local folder linking is not available', 'ربط المجلد المحلي غير متاح'),
        description: externalFsUnsupportedReason(isAr),
        confirmLabel: t('OK', 'حسناً')
      });
      return;
    }
    let dir;
    try {
      dir = await pickVaultDirectory();
    } catch {
      feedback.error(t('Could not open the folder.', 'تعذّر فتح المجلد.'));
      return;
    }
    if (!dir) return;
    setExternalBusy(true);
    try {
      const files = await listVaultMarkdownFiles(dir);
      if (files.length === 0) {
        feedback.info(
          t('No Markdown or text files were found in that folder.', 'لم تُعثر على ملفات Markdown أو نص في هذا المجلد.')
        );
        return;
      }
      const entries: Array<{
        relativePath: string;
        title: string;
        content: string;
        contentType: 'markdown' | 'text';
        externalFileMetadata: NonNullable<JournalDocument['externalFileMetadata']>;
        handle: (typeof files)[number]['handle'];
      }> = [];
      let unreadable = 0;
      for (const file of files) {
        const kind = classifyImportFile(file.name);
        if (!kind) continue;
        const read = await readExternalFile(file.handle, dir.name, file.relativePath);
        if ('error' in read) {
          unreadable += 1;
          continue;
        }
        entries.push({
          relativePath: file.relativePath,
          title: file.name.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Untitled',
          content: read.content,
          contentType: kind === 'text' ? 'text' : 'markdown',
          externalFileMetadata: read.metadata,
          handle: file.handle
        });
      }
      if (entries.length === 0) {
        feedback.error(t('None of the files could be read.', 'تعذّرت قراءة أي من الملفات.'));
        return;
      }
      const result = useNuqtaStore.getState().registerExternalJournalDocuments(
        dir.name,
        entries.map(({ handle: _handle, ...entry }) => entry)
      );
      for (const created of result.created) {
        const entry = entries.find((item) => item.relativePath === created.relativePath);
        if (entry) registerExternalHandle(created.docId, entry.handle, dir.name, entry.relativePath);
      }
      if (result.created.length > 0) {
        const state = useNuqtaStore.getState();
        const expanded = new Set(prefsRef.current.expandedFolders);
        for (const created of result.created) {
          const doc = state.journalDocuments.find((item) => item.id === created.docId);
          if (doc?.folderId) expanded.add(doc.folderId);
        }
        patchPrefs({ expandedFolders: [...expanded] });
        openDoc(result.created[0].docId);
        checkExternalDoc(result.created[0].docId);
      }
      if (!result.persisted) {
        feedback.error(
          t(
            'Some linked notes could not be persisted (storage may be full).',
            'تعذّر حفظ بعض الملاحظات المرتبطة (قد تكون المساحة ممتلئة).'
          )
        );
      } else {
        feedback.success(
          t(
            `Opened folder “${dir.name}”: ${result.created.length} linked file${result.created.length === 1 ? '' : 's'}${result.skipped.length > 0 ? `, ${result.skipped.length} skipped` : ''}${unreadable > 0 ? `, ${unreadable} unreadable` : ''}. Edits stay local until you save back.`,
            `فُتح المجلد «${dir.name}»: ${result.created.length} ملف مرتبط${result.skipped.length > 0 ? `، تخطي ${result.skipped.length}` : ''}${unreadable > 0 ? `، ${unreadable} غير قابل للقراءة` : ''}. تبقى التعديلات محلية حتى تحفظها في الملف.`
          )
        );
      }
    } catch {
      feedback.error(t('Could not read that folder.', 'تعذّرت قراءة هذا المجلد.'));
    } finally {
      setExternalBusy(false);
    }
  }, [checkExternalDoc, isAr, openDoc, patchPrefs, t]);

  const openExternalFile = useCallback(async () => {
    if (!isExternalFilePickerSupported()) {
      await dialogs.alert({
        title: t('Individual file linking is not available', 'ربط ملف مفرد غير متاح'),
        description: externalFsUnsupportedReason(isAr),
        confirmLabel: t('OK', 'حسناً')
      });
      return;
    }
    let handles;
    try {
      handles = await pickExternalMarkdownFiles();
    } catch {
      feedback.error(t('Could not open the file.', 'تعذّر فتح الملف.'));
      return;
    }
    if (handles.length === 0) return;
    setExternalBusy(true);
    try {
      let lastOpened: string | null = null;
      for (const handle of handles.slice(0, 20)) {
        let file: File;
        try {
          file = await handle.getFile();
        } catch {
          feedback.error(t('Could not read a selected file.', 'تعذّرت قراءة أحد الملفات المحددة.'));
          continue;
        }
        const kind = classifyImportFile(file.name);
        if (!kind) continue;
        const state = useNuqtaStore.getState();
        const existing = state.journalDocuments.find(
          (doc) =>
            !doc.deletedAt &&
            doc.externalFileMetadata?.vaultName === EXTERNAL_SINGLE_VAULT &&
            doc.externalFileMetadata?.relativePath === file.name
        );
        if (existing) {
          registerExternalHandle(existing.id, handle, EXTERNAL_SINGLE_VAULT, file.name);
          checkExternalDoc(existing.id);
          lastOpened = existing.id;
          feedback.info(
            t(`“${file.name}” is already linked — opened the existing note.`, `«${file.name}» مرتبط مسبقاً — فُتحت الملاحظة الموجودة.`)
          );
          continue;
        }
        const read = await readExternalFile(handle, EXTERNAL_SINGLE_VAULT, file.name);
        if ('error' in read) {
          const reason = read.error === 'too_large'
            ? t('larger than the 12 MB limit', 'أكبر من حد 12 ميجابايت')
            : read.error === 'empty'
              ? t('empty', 'فارغ')
              : t('unreadable', 'غير قابل للقراءة');
          feedback.error(`${file.name}: ${reason}`);
          continue;
        }
        const baseTitle = file.name.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Untitled';
        const doc = state.createJournalDocument({
          title: baseTitle,
          content: read.content,
          contentType: kind === 'text' ? 'text' : 'markdown',
          sourceFormat: 'external-markdown'
        });
        useNuqtaStore.getState().updateJournalDocumentMeta(doc.id, { externalFileMetadata: read.metadata });
        registerExternalHandle(doc.id, handle, EXTERNAL_SINGLE_VAULT, file.name);
        checkExternalDoc(doc.id);
        lastOpened = doc.id;
      }
      if (lastOpened) openDoc(lastOpened);
    } catch {
      feedback.error(t('Could not read the selected files.', 'تعذّرت قراءة الملفات المحددة.'));
    } finally {
      setExternalBusy(false);
    }
  }, [checkExternalDoc, isAr, openDoc, t]);

  const noticeExternalSaveResult = useCallback(
    async (error: 'permission' | 'write_failed' | 'not_linked' | 'conflict' | 'missing') => {
      if (error === 'conflict' || error === 'missing') {
        setExternalStatus((prev) => ({ ...prev, [activeDocLive?.id || '']: 'changed' }));
        return;
      }
      const description =
        error === 'permission'
          ? t(
              'Permission to write to the external file was denied or revoked. Re-open the file and allow write access, or export a Markdown copy.',
              'رُفض إذن الكتابة في الملف الخارجي أو أُلغي. أعد فتح الملف واسمح بالكتابة، أو صدّر نسخة Markdown.'
            )
          : t('The external file could not be written. Your note is still saved inside NUQTA.', 'تعذّرت الكتابة في الملف الخارجي. ملاحظتك لا تزال محفوظة داخل NUQTA.');
      await dialogs.alert({
        title: t('Could not save to the external file', 'تعذّر الحفظ في الملف الخارجي'),
        description,
        confirmLabel: t('OK', 'حسناً')
      });
    },
    [activeDocLive, t]
  );

  const saveExternal = useCallback(
    async (docId: string) => {
      if (draftsRef.current[docId]) await saveOne(docId);
      const state = useNuqtaStore.getState();
      const latest = state.journalDocuments.find((item) => item.id === docId);
      const meta = latest?.externalFileMetadata;
      if (!latest || !meta) return;
      const handle = getExternalHandle(docId);
      if (!handle) {
        setExternalStatus((prev) => ({ ...prev, [docId]: 'unlinked' }));
        const exportCopy = await dialogs.confirm({
          title: t('File link is not active in this session', 'رابط الملف غير نشط في هذه الجلسة'),
          description: t(
            'Browsers cannot restore access to an external file after a reload without asking again. Open the file from the explorer footer to re-link it, or export a Markdown copy.',
            'لا تستطيع المتصفحات استعادة الوصول إلى ملف خارجي بعد إعادة التحميل دون طلب ذلك مجدداً. أعد فتح الملف من أسفل المستكشف لإعادة ربطه، أو صدّر نسخة Markdown.'
          ),
          confirmLabel: t('Export a copy', 'تصدير نسخة'),
          cancelLabel: t('Cancel', 'إلغاء')
        });
        if (exportCopy) exportDoc(latest);
        return;
      }
      if (draftsRef.current[docId]) {
        const saved = await saveOne(docId);
        if (!saved) return;
      }
      const fresh = useNuqtaStore.getState().journalDocuments.find((item) => item.id === docId);
      const freshMeta = fresh?.externalFileMetadata;
      if (!fresh || !freshMeta) return;
      let result = await writeExternalFile(handle, freshMeta, fresh.content);
      if (!result.ok && result.error === 'conflict') {
        const overwrite = await dialogs.confirm({
          title: t('File changed on disk', 'تغيّر الملف على القرص'),
          description: t(
            'The external file was modified outside NUQTA since it was opened. Overwrite it with this note, or keep the local copy only?',
            'عُدّل الملف الخارجي خارج NUQTA منذ فتحه. هل تريد استبداله بهذه الملاحظة أم الإبقاء على النسخة المحلية فقط؟'
          ),
          confirmLabel: t('Overwrite file', 'استبدال الملف'),
          cancelLabel: t('Keep local copy', 'إبقاء النسخة المحلية'),
          tone: 'warning'
        });
        if (!overwrite) return;
        result = await writeExternalFile(handle, freshMeta, fresh.content, true);
      }
      if (!result.ok) {
        await noticeExternalSaveResult(result.error);
        return;
      }
      useNuqtaStore.getState().updateJournalDocumentMeta(docId, { externalFileMetadata: result.metadata });
      setExternalStatus((prev) => omitKey(prev, docId));
      feedback.success(t('Saved to the external file', 'حُفظ في الملف الخارجي'));
    },
    [exportDoc, noticeExternalSaveResult, saveOne, t]
  );

  const reloadExternalFromFile = useCallback(
    async (docId: string) => {
      const state = useNuqtaStore.getState();
      const doc = state.journalDocuments.find((item) => item.id === docId);
      const meta = doc?.externalFileMetadata;
      if (!doc || !meta) return;
      const handle = getExternalHandle(docId);
      if (!handle) {
        setExternalStatus((prev) => ({ ...prev, [docId]: 'unlinked' }));
        return;
      }
      const read = await readExternalFile(handle, meta.vaultName, meta.relativePath);
      if ('error' in read) {
        setExternalStatus((prev) => ({ ...prev, [docId]: 'missing' }));
        feedback.error(t('The external file could not be read.', 'تعذّرت قراءة الملف الخارجي.'));
        return;
      }
      if (draftsRef.current[docId]) {
        const replace = await dialogs.confirm({
          title: t('Replace local edits with the file on disk?', 'استبدال التعديلات المحلية بملف القرص؟'),
          description: t(
            'Your unsaved local edits to this note will be discarded and replaced with the external file content.',
            'ستُتجاهل تعديلاتك المحلية غير المحفوظة لهذه الملاحظة وتُستبدل بمحتوى الملف الخارجي.'
          ),
          confirmLabel: t('Reload from file', 'إعادة التحميل من الملف'),
          cancelLabel: t('Cancel', 'إلغاء'),
          tone: 'warning'
        });
        if (!replace) return;
        commitDrafts(omitKey(draftsRef.current, docId));
      }
      const saved = useNuqtaStore.getState().saveJournalDocumentContent(docId, read.content);
      if (!saved.ok) {
        feedback.error(t('Could not store the reloaded content.', 'تعذّر تخزين المحتوى المُعاد تحميله.'));
        return;
      }
      useNuqtaStore.getState().updateJournalDocumentMeta(docId, { externalFileMetadata: read.metadata });
      setExternalStatus((prev) => omitKey(prev, docId));
      feedback.success(t('Reloaded from the external file', 'أُعيد التحميل من الملف الخارجي'));
    },
    [commitDrafts, t]
  );

  /* ------------------------------------------------------------ conflict/recovery */
  const reloadLatest = useCallback(
    (docId: string) => {
      commitDrafts(omitKey(draftsRef.current, docId));
      setConflicts((prev) => omitKey(prev, docId));
      setSaveStates((prev) => ({ ...prev, [docId]: { state: 'saved' } }));
      feedback.info(t('Reloaded the latest version', 'أُعيد تحميل أحدث نسخة'));
    },
    [commitDrafts, t]
  );

  const overwriteConflict = useCallback(
    (docId: string) => {
      setConflicts((prev) => omitKey(prev, docId));
      void saveOne(docId, true);
    },
    [saveOne]
  );

  const recoveredIds = useMemo(
    () => Object.keys(drafts).filter((id) => drafts[id]?.recovered),
    [drafts]
  );

  const discardRecovered = useCallback(async () => {
    const count = recoveredIds.length;
    if (count === 0) return;
    const ok = await dialogs.confirm({
      title: t(`Discard ${count} recovered draft${count === 1 ? '' : 's'}?`, `تجاهل ${count} مسودة مستعادة؟`),
      description: t(
        'Recovered unsaved changes from your last session will be dropped and the saved versions will be shown.',
        'ستُحذف التغييرات غير المحفوظة المستعادة من جلستك الأخيرة وتُعرض النسخ المحفوظة.'
      ),
      confirmLabel: t('Discard drafts', 'تجاهل المسودات'),
      cancelLabel: t('Cancel', 'إلغاء'),
      tone: 'danger'
    });
    if (!ok) return;
    const next = { ...draftsRef.current };
    for (const id of recoveredIds) delete next[id];
    commitDrafts(next);
  }, [commitDrafts, recoveredIds, t]);

  const saveRecovered = useCallback(() => {
    const ids = recoveredIds;
    const next = { ...draftsRef.current };
    for (const id of ids) {
      if (next[id]) next[id] = { ...next[id], recovered: false };
    }
    commitDrafts(next);
    for (const id of ids) void saveOne(id);
  }, [commitDrafts, recoveredIds, saveOne]);

  /* ------------------------------------------------------------- outline/meta */
  const activeContent = activeDocLive ? drafts[activeDocLive.id]?.content ?? activeDocLive.content : '';
  const splitContent = splitDocLive ? drafts[splitDocLive.id]?.content ?? splitDocLive.content : '';

  const sourceOutline = useMemo(() => extractSourceOutline(activeContent), [activeContent]);
  const outline = useMemo(() => {
    if (!activeDocLive) return [];
    if (prefs.mode === 'source' || !previewOutline) return sourceOutline;
    return previewOutline.map((item, index) => ({
      index,
      level: item.level,
      text: item.text,
      line: sourceOutline[index]?.line ?? 0
    }));
  }, [activeDocLive, prefs.mode, previewOutline, sourceOutline]);

  const handleOutlineChange = useCallback((items: JournalOutlineItem[]) => {
    setPreviewOutline(items);
  }, []);

  const jumpToHeading = useCallback(
    (index: number) => {
      const item = outline.find((entry) => entry.index === index) ?? outline[index];
      if (!item) return;
      setJumpRequest({ index: item.index, line: item.line, nonce: Date.now() });
      setActiveHeadingIndex(item.index);
    },
    [outline]
  );

  const handleDailyNavigate = useCallback(
    (dateKey: string) => {
      openDaily(dateKey);
    },
    [openDaily]
  );

  /* --------------------------------------------------------------- resizing */
  const startResize = useCallback(
    (side: 'explorer' | 'right', event: React.PointerEvent<HTMLDivElement>) => {
      if (window.innerWidth <= 900) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = side === 'explorer' ? prefsRef.current.explorerWidth : prefsRef.current.rightWidth;
      const onMove = (moveEvent: PointerEvent) => {
        if (side === 'explorer') {
          const delta = isAr ? startX - moveEvent.clientX : moveEvent.clientX - startX;
          patchPrefs({ explorerWidth: Math.min(480, Math.max(180, startWidth + delta)) });
        } else {
          const delta = isAr ? moveEvent.clientX - startX : startX - moveEvent.clientX;
          patchPrefs({ rightWidth: Math.min(480, Math.max(200, startWidth + delta)) });
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        document.body.classList.remove('jv-resizing');
      };
      document.body.classList.add('jv-resizing');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [isAr, patchPrefs]
  );

  const resizeWithKeyboard = (side: 'explorer' | 'right', delta: number) => {
    if (side === 'explorer') {
      patchPrefs({ explorerWidth: Math.min(480, Math.max(180, prefsRef.current.explorerWidth + delta)) });
    } else {
      patchPrefs({ rightWidth: Math.min(480, Math.max(200, prefsRef.current.rightWidth + delta)) });
    }
  };

  /* ------------------------------------------------------------- shortcuts */
  const handlePageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && dragDepthRef.current > 0) {
      resetDropOverlay();
      return;
    }
    if (event.key === 'Escape' && !(event.target as HTMLElement | null)?.closest?.('[role="dialog"]')) {
      if (mobileExplorerOpen) {
        setMobileExplorerOpen(false);
        return;
      }
      if (mobileRightOpen) {
        setMobileRightOpen(false);
        return;
      }
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      void saveAll(false);
      return;
    }
    if (mod && event.shiftKey && (event.key === 'n' || event.key === 'N')) {
      event.preventDefault();
      createDoc(null);
      return;
    }
    if (mod && (event.key === 'p' || event.key === 'P')) {
      event.preventDefault();
      const input = document.querySelector<HTMLInputElement>('.jv-search input');
      input?.focus();
      input?.select();
    }
  };

  /* ------------------------------------------------------------- render vars */
  const savedStateFor = (docId: string): { state: PaneSaveState; error?: string } => {
    if (conflicts[docId]) return { state: 'dirty' };
    const draft = drafts[docId];
    const entry = saveStates[docId];
    if (entry?.state === 'error') {
      const message = entry.code === 'not_found'
        ? t('This note no longer exists in storage. Copy your text before closing.', 'هذه الملاحظة لم تعد موجودة في التخزين. انسخ نصك قبل الإغلاق.')
        : t(
            'Could not save to local storage. Your text is kept as a draft — free some space and retry.',
            'تعذّر الحفظ في التخزين المحلي. نُصّ محفوظ كمسودة — وفّر مساحة وأعد المحاولة.'
          );
      return { state: 'error', error: message };
    }
    if (entry?.state === 'saving') return { state: 'saving' };
    if (draft) return { state: 'dirty' };
    return { state: 'saved' };
  };

  const activeSave = activeDocLive ? savedStateFor(activeDocLive.id) : { state: 'saved' as PaneSaveState };
  const anyDirty = Object.keys(drafts).length > 0;
  const activeConflict = activeDocLive ? conflicts[activeDocLive.id] : undefined;
  const activeExternalStatus = activeDocLive ? externalStatus[activeDocLive.id] : undefined;
  const dirtyDocIds = useMemo(() => new Set(Object.keys(drafts)), [drafts]);

  useWorkspaceTabGuard('journal', anyDirty);

  const activeAsset = assetPreviewId ? getJournalAsset(assetPreviewId) : undefined;
  void assetsVersion;

  const modeOptions: Array<{ id: JournalMode; label: string; icon: IconName; hint: string }> = [
    { id: 'wysiwyg', label: t('Write', 'كتابة'), icon: 'edit', hint: t('Unified rich-text editor with live formatting', 'محرر نصي موحّد بتنسيق مباشر') },
    { id: 'source', label: t('Source', 'المصدر'), icon: 'code', hint: t('Markdown source with syntax highlighting', 'مصدر Markdown مع تظليل الصياغة') },
    { id: 'reading', label: t('Reading', 'قراءة'), icon: 'eye', hint: t('Clean read-only view', 'عرض قراءة نظيف للقراءة فقط') }
  ];

  const directionLabels: Record<JournalDirectionPref, { en: string; ar: string }> = {
    auto: { en: 'Auto', ar: 'تلقائي' },
    rtl: { en: 'RTL', ar: 'يمين-يسار' },
    ltr: { en: 'LTR', ar: 'يسار-يمين' }
  };

  const writingToolsOptions: Array<{ id: 'always' | 'hybrid' | 'slash'; label: string; description: string; icon: IconName }> = [
    {
      id: 'always',
      label: t('Always visible', 'دائم الظهور'),
      description: t(
        'A full, compact formatting toolbar stays above the editor.',
        'شريط تنسيق كامل ومضغوط يبقى ظاهرًا أعلى المحرر.'
      ),
      icon: 'text'
    },
    {
      id: 'hybrid',
      label: t('Hybrid', 'هجين'),
      description: t(
        'A minimal toolbar for the essentials, plus the full slash menu.',
        'شريط مصغّر للأساسيات مع قائمة الشرطة المائلة الكاملة.'
      ),
      icon: 'split'
    },
    {
      id: 'slash',
      label: t('Slash commands', 'أوامر الشرطة المائلة'),
      description: t(
        'No permanent toolbar. Type / for commands; selecting text still opens quick formatting.',
        'بدون شريط دائم. اكتب / للأوامر؛ وسيظهر تنسيق سريع عند تحديد النص.'
      ),
      icon: 'slash'
    }
  ];

  const cycleDirection = () => {
    const order: JournalDirectionPref[] = ['auto', 'rtl', 'ltr'];
    const next = order[(order.indexOf(prefs.direction) + 1) % order.length];
    patchPrefs({ direction: next });
  };

  const statusLabel = (() => {
    if (!activeDocLive) return null;
    if (activeConflict) return { text: t('Conflict — review changes', 'تعارض — راجع التغييرات'), cls: 'jv-status-error' };
    if (activeSave.state === 'error') return { text: t('Save failed', 'فشل الحفظ'), cls: 'jv-status-error' };
    if (activeSave.state === 'saving') return { text: t('Saving…', 'جارٍ الحفظ…'), cls: 'jv-status-saving' };
    if (activeSave.state === 'dirty') return { text: t('Unsaved changes', 'تغييرات غير محفوظة'), cls: 'jv-status-dirty' };
    return { text: t('Saved', 'محفوظ'), cls: 'jv-status-saved' };
  })();

  const visibleOutline = activeHeadingIndex >= outline.length ? -1 : activeHeadingIndex;
  const rootStyle = {
    ['--jv-explorer-w' as string]: `${prefs.explorerWidth}px`,
    ['--jv-right-w' as string]: `${prefs.rightWidth}px`
  } as React.CSSProperties;

  const rightPanelVisible = Boolean(activeDocLive) && (isMobile ? mobileRightOpen : prefs.rightPanelOpen);
  const rightPanelPressed = isMobile ? mobileRightOpen : prefs.rightPanelOpen;
  const toggleExplorerDrawer = () => {
    setMobileExplorerOpen((open) => {
      const next = !open;
      if (next) setMobileRightOpen(false);
      return next;
    });
  };
  const toggleRightPanel = () => {
    if (isMobile) {
      setMobileRightOpen((open) => {
        const next = !open;
        if (next) setMobileExplorerOpen(false);
        return next;
      });
    } else {
      patchPrefs({ rightPanelOpen: !prefs.rightPanelOpen });
    }
  };

  return (
    <div
      className="nq-journal-page"
      dir={isAr ? 'rtl' : 'ltr'}
      style={rootStyle}
      onKeyDown={handlePageKeyDown}
      onDragEnter={handlePageDragEnter}
      onDragOver={handlePageDragOver}
      onDragLeave={handlePageDragLeave}
      onDrop={(event) => void handlePageDrop(event)}
    >
      <div className="jv-shell">
        {/* ------------------------------------------------------------- topbar */}
        <header className="jv-topbar">
          <button
            type="button"
            className="jv-btn jv-btn--icon jv-mobile-only"
            onClick={toggleExplorerDrawer}
            aria-label={t('Toggle document explorer', 'تبديل مستكشف المستندات')}
            aria-expanded={mobileExplorerOpen}
            title={t('Explorer', 'المستكشف')}
          >
            <NuqtaIcon name="menu" className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--icon"
            onClick={() => patchPrefs({ explorerCollapsed: !prefs.explorerCollapsed })}
            aria-label={prefs.explorerCollapsed ? t('Show explorer', 'إظهار المستكشف') : t('Hide explorer', 'إخفاء المستكشف')}
            aria-pressed={!prefs.explorerCollapsed}
            title={prefs.explorerCollapsed ? t('Show explorer', 'إظهار المستكشف') : t('Hide explorer', 'إخفاء المستكشف')}
          >
            <NuqtaIcon name="panel" className="w-4 h-4" />
          </button>
          <span className="jv-topbar-brand">
            <NuqtaIcon name="notebook" className="w-4 h-4" />
            <span>
              NUQTA / <strong>{t('Journal & Writing', 'اليوميات والتدوين')}</strong>
            </span>
          </span>

          <div className="jv-topbar-spacer" />

          <div className="jv-seg" role="group" aria-label={t('Editor mode', 'وضع المحرر')}>
            {modeOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className="jv-btn"
                aria-pressed={prefs.mode === option.id}
                onClick={() => patchPrefs({ mode: option.id })}
                title={option.hint}
              >
                <NuqtaIcon name={option.icon} className="w-3.5 h-3.5" />
                {option.label}
              </button>
            ))}
          </div>

          <div
            className="jv-writing-prefs"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setWritingToolsOpen(false);
                writingToolsTriggerRef.current?.focus({ preventScroll: true });
              }
            }}
          >
            <button
              ref={writingToolsTriggerRef}
              type="button"
              className="jv-btn"
              aria-haspopup="true"
              aria-expanded={writingToolsOpen}
              aria-controls="jv-writing-prefs-panel"
              aria-label={t('Writing tools display', 'طريقة عرض أدوات الكتابة')}
              title={t('Writing tools display', 'طريقة عرض أدوات الكتابة')}
              onClick={() => setWritingToolsOpen((open) => !open)}
            >
              <NuqtaIcon name="pen" className="w-3.5 h-3.5" />
              <span className="jv-btn-label-wide">{t('Writing tools', 'أدوات الكتابة')}</span>
              <NuqtaIcon name="chevronDown" className="w-3 h-3" />
            </button>
            {writingToolsOpen && (
              <div
                className="jv-writing-prefs-panel"
                id="jv-writing-prefs-panel"
                role="group"
                aria-label={t('Writing tools display', 'طريقة عرض أدوات الكتابة')}
              >
                <div className="jv-writing-prefs-head">
                  <span className="jv-writing-prefs-title">{t('Writing tools', 'أدوات الكتابة')}</span>
                  <span className="jv-writing-prefs-hint">
                    {t('Commands are always available with /', 'الأوامر متاحة دائمًا عبر /')}
                  </span>
                </div>
                <fieldset className="jv-writing-prefs-options">
                  <legend className="jv-sr-only">{t('Toolbar display mode', 'طريقة عرض شريط الأدوات')}</legend>
                  {writingToolsOptions.map((option) => (
                    <label
                      key={option.id}
                      className={`jv-writing-pref-option ${prefs.writingTools === option.id ? 'is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="jv-writing-tools"
                        value={option.id}
                        checked={prefs.writingTools === option.id}
                        onChange={() => {
                          patchPrefs({ writingTools: option.id });
                          setWritingToolsOpen(false);
                          requestAnimationFrame(() => writingToolsTriggerRef.current?.focus({ preventScroll: true }));
                        }}
                      />
                      <span className="jv-writing-pref-icon"><NuqtaIcon name={option.icon} className="w-3.5 h-3.5" /></span>
                      <span className="jv-writing-pref-copy">
                        <strong>{option.label}</strong>
                        <span>{option.description}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </div>
            )}
          </div>

          <div className="jv-topbar-group">
            <button
              type="button"
              className="jv-btn"
              onClick={() => openDaily(todayKey)}
              title={t("Today's daily note", 'ملاحظة اليوم')}
            >
              <NuqtaIcon name="calendar" className="w-3.5 h-3.5" />
              <span className="jv-btn-label-wide">{t('Today', 'اليوم')}</span>
            </button>
            <button
              type="button"
              className="jv-btn"
              onClick={() => {
                setImportCandidates([]);
                setImportOpen(true);
              }}
              title={t('Import Markdown or text files', 'استيراد ملفات Markdown أو نص')}
            >
              <NuqtaIcon name="upload" className="w-3.5 h-3.5" />
              <span className="jv-btn-label-wide">{t('Import', 'استيراد')}</span>
            </button>
            <button
              type="button"
              className="jv-btn jv-btn--primary"
              onClick={() => createDoc(null)}
              title={t('New note (Ctrl+Shift+N)', 'ملاحظة جديدة (Ctrl+Shift+N)')}
            >
              <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
              <span className="jv-btn-label-wide">{t('New note', 'ملاحظة جديدة')}</span>
            </button>
            <button
              type="button"
              className="jv-btn jv-btn--icon"
              onClick={() => setTemplateOpen(true)}
              title={t('Daily note template', 'قالب اليومية')}
              aria-label={t('Daily note template', 'قالب اليومية')}
            >
              <NuqtaIcon name="settings" className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="jv-btn jv-btn--icon"
              onClick={toggleRightPanel}
              aria-pressed={rightPanelPressed}
              title={rightPanelPressed ? t('Hide side panel', 'إخفاء اللوحة الجانبية') : t('Show outline & properties', 'إظهار المخطط والخصائص')}
              aria-label={t('Toggle side panel', 'تبديل اللوحة الجانبية')}
            >
              <NuqtaIcon name="list" className="w-3.5 h-3.5" />
            </button>
          </div>
          {externalBusy && (
            <span className="jv-chip" role="status">
              {t('Reading external files…', 'قراءة الملفات الخارجية…')}
            </span>
          )}
        </header>

        {/* --------------------------------------------------------------- body */}
        <div className="jv-body">
          <JournalExplorer
            docs={docs}
            folders={folders}
            activeDocId={activeDocLive?.id ?? null}
            isAr={isAr}
            todayKey={todayKey}
            expandedFolders={prefs.expandedFolders}
            mobileOpen={mobileExplorerOpen}
            onExpandedFoldersChange={(ids) => patchPrefs({ expandedFolders: ids })}
            dirtyDocIds={dirtyDocIds}
            onOpenDoc={(id) => openDoc(id)}
            onOpenDocSplit={(id) => openDoc(id, { split: true })}
            onCreateDoc={(folderId) => createDoc(folderId)}
            onCreateFolder={(parentId) => void createFolder(parentId)}
            onRenameDoc={(doc) => void renameDoc(doc)}
            onRenameFolder={(folder) => void renameFolder(folder)}
            onDeleteDoc={(doc) => void deleteDoc(doc)}
            onRestoreDoc={(doc) => restoreDoc(doc)}
            onPurgeDoc={(doc) => void purgeDoc(doc)}
            onEmptyTrash={() => void emptyTrash()}
            onDeleteFolder={(folder) => void deleteFolder(folder)}
            onMoveDoc={moveDoc}
            onMoveFolder={moveFolder}
            onDropDocOnDoc={dropDocOnDoc}
            onToggleFavorite={(doc) => updateMeta(doc.id, { favorite: !doc.favorite })}
            onTogglePin={(doc) => updateMeta(doc.id, { pinned: !doc.pinned })}
            onExportDoc={exportDoc}
            onOpenImport={() => {
              setImportCandidates([]);
              setImportOpen(true);
            }}
            onOpenDaily={openDaily}
            onOpenExternalVault={() => void openExternalVault()}
            onOpenExternalFile={() => void openExternalFile()}
            onOpenAttachments={() => setAttachmentsOpen(true)}
          />
          {!prefs.explorerCollapsed && (
            <div
              className="jv-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('Resize explorer', 'تغيير عرض المستكشف')}
              tabIndex={0}
              onPointerDown={(event) => startResize('explorer', event)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  resizeWithKeyboard('explorer', isAr ? 16 : -16);
                } else if (event.key === 'ArrowRight') {
                  event.preventDefault();
                  resizeWithKeyboard('explorer', isAr ? -16 : 16);
                }
              }}
            />
          )}

          <main className="jv-main">
            {/* ------------------------------------------------------- tabs */}
            <div className="jv-tabbar">
              <div className="jv-tabs-scroll" role="tablist" aria-label={t('Open notes', 'الملاحظات المفتوحة')}>
                {openTabs.map((doc) => {
                  const isActive = doc.id === activeDocLive?.id;
                  const isSplit = doc.id === splitDocLive?.id;
                  const dirty = Boolean(drafts[doc.id]);
                  return (
                    <div
                      key={doc.id}
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      className={`jv-tab ${isActive ? 'is-active' : ''} ${isSplit ? 'is-split' : ''}`}
                      title={doc.title}
                      draggable
                      data-jv-tab={doc.id}
                      onClick={() => openDoc(doc.id)}
                      onAuxClick={(event) => {
                        if (event.button === 1) {
                          event.preventDefault();
                          void closeTab(doc.id);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          openDoc(doc.id);
                        } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                          event.preventDefault();
                          const index = openTabs.findIndex((item) => item.id === doc.id);
                          const delta = event.key === 'ArrowRight' ? (isAr ? -1 : 1) : isAr ? 1 : -1;
                          const nextDoc = openTabs[(index + delta + openTabs.length) % openTabs.length];
                          if (nextDoc) openDoc(nextDoc.id);
                        }
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.setData(TAB_DRAG_MIME, doc.id);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(event) => {
                        if (Array.from(event.dataTransfer.types || []).includes(TAB_DRAG_MIME)) {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        }
                      }}
                      onDrop={(event) => {
                        const dragId = event.dataTransfer.getData(TAB_DRAG_MIME);
                        if (!dragId) return;
                        event.preventDefault();
                        event.stopPropagation();
                        reorderTabs(dragId, doc.id);
                      }}
                    >
                      <span className="jv-row-icon">
                        <NuqtaIcon
                          name={doc.dailyDate ? 'calendar' : doc.contentType === 'text' ? 'text' : 'notebook'}
                          className="w-3 h-3"
                        />
                      </span>
                      <span className="jv-tab-label">{doc.title || t('Untitled', 'بدون عنوان')}</span>
                      {dirty && <span className="jv-tab-dot" aria-label={t('Unsaved changes', 'تغييرات غير محفوظة')} />}
                      <button
                        type="button"
                        className="jv-tab-close"
                        aria-label={t(`Close ${doc.title}`, `إغلاق ${doc.title}`)}
                        title={t('Close tab', 'إغلاق التبويب')}
                        tabIndex={-1}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          void closeTab(doc.id);
                        }}
                      >
                        <NuqtaIcon name="close" className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="jv-tab-actions">
                <button
                  type="button"
                  className="jv-btn jv-btn--icon"
                  onClick={reopenClosedTab}
                  disabled={prefs.closedTabIds.length === 0}
                  title={t('Reopen closed tab', 'إعادة فتح تبويب مغلق')}
                  aria-label={t('Reopen closed tab', 'إعادة فتح تبويب مغلق')}
                >
                  <NuqtaIcon name="restore" className="w-3.5 h-3.5" />
                </button>
                {splitDocLive && (
                  <button
                    type="button"
                    className="jv-btn jv-btn--icon"
                    onClick={closeSplit}
                    title={t('Close split view', 'إغلاق العرض المقسّم')}
                    aria-label={t('Close split view', 'إغلاق العرض المقسّم')}
                  >
                    <NuqtaIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* ------------------------------------------------------- banners */}
            {recoveredIds.length > 0 && (
              <div className="jv-banner jv-banner--warning" role="status">
                <span>
                  {t(
                    `Recovered ${recoveredIds.length} unsaved draft${recoveredIds.length === 1 ? '' : 's'} from before the last reload.`,
                    `استُعيدت ${recoveredIds.length} مسودة غير محفوظة من قبل إعادة التحميل الأخيرة.`
                  )}
                </span>
                <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={saveRecovered}>
                  <NuqtaIcon name="save" className="w-3.5 h-3.5" />
                  {t('Save recovered', 'حفظ المستعاد')}
                </button>
                <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost jv-btn--danger" onClick={() => void discardRecovered()}>
                  {t('Discard', 'تجاهل')}
                </button>
              </div>
            )}
            {activeConflict && activeDocLive && (
              <div className="jv-banner jv-banner--danger" role="alert">
                <span>
                  {t(
                    'This note changed elsewhere while you were editing. Reload the latest version or overwrite it with your draft.',
                    'تغيّرت هذه الملاحظة في مكان آخر أثناء تحريرك. أعد تحميل أحدث نسخة أو استبدلها بمسودتك.'
                  )}
                </span>
                <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={() => reloadLatest(activeDocLive.id)}>
                  {t('Reload latest', 'تحميل الأحدث')}
                </button>
                <button
                  type="button"
                  className="jv-btn jv-btn--sm jv-btn--ghost jv-btn--danger"
                  onClick={() => overwriteConflict(activeDocLive.id)}
                >
                  {t('Overwrite with my draft', 'استبدال بمسودتي')}
                </button>
              </div>
            )}
            {activeDocLive && activeExternalStatus && (
              <div
                className={`jv-banner ${activeExternalStatus === 'changed' || activeExternalStatus === 'missing' ? 'jv-banner--warning' : ''}`}
                role="status"
              >
                <span>
                  {activeExternalStatus === 'changed' &&
                    t(
                      'The external file changed on disk since it was opened.',
                      'تغيّر الملف الخارجي على القرص منذ فتحه.'
                    )}
                  {activeExternalStatus === 'missing' &&
                    t(
                      'The external file could not be found or read.',
                      'تعذّر العثور على الملف الخارجي أو قراءته.'
                    )}
                  {activeExternalStatus === 'permission' &&
                    t(
                      'Write permission to the external file was lost.',
                      'فُقد إذن الكتابة في الملف الخارجي.'
                    )}
                  {activeExternalStatus === 'unlinked' &&
                    t(
                      'This note is linked to an external file, but the connection is not active in this session. Changes stay inside NUQTA.',
                      'هذه الملاحظة مرتبطة بملف خارجي، لكن الاتصال غير نشط في هذه الجلسة. تبقى التغييرات داخل NUQTA.'
                    )}
                </span>
                {(activeExternalStatus === 'changed' || activeExternalStatus === 'missing') && (
                  <button
                    type="button"
                    className="jv-btn jv-btn--sm jv-btn--ghost"
                    onClick={() => void reloadExternalFromFile(activeDocLive.id)}
                  >
                    {t('Reload from file', 'إعادة التحميل من الملف')}
                  </button>
                )}
                <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={() => exportDoc(activeDocLive)}>
                  <NuqtaIcon name="download" className="w-3.5 h-3.5" />
                  {t('Export copy', 'تصدير نسخة')}
                </button>
              </div>
            )}

            {/* -------------------------------------------------------- panes */}
            {activeDocLive ? (
              <div className="jv-panes">
                <JournalEditorPane
                  key={`primary-${activeDocLive.id}`}
                  doc={activeDocLive}
                  content={activeContent}
                  docs={docs}
                  isAr={isAr}
                  isPrimary
                  isSplit={Boolean(splitDocLive)}
                  mode={prefs.mode}
                  lineWrap={prefs.lineWrap}
                  directionPref={prefs.direction}
                  writingTools={prefs.writingTools}
                  dirty={Boolean(drafts[activeDocLive.id])}
                  saveState={activeSave.state}
                  saveError={activeSave.error}
                  resolver={resolver}
                  onContentChange={handleContentChange}
                  onTitleCommit={handleTitleCommit}
                  onSaveNow={handleSaveNow}
                  onUpdateMeta={updateMeta}
                  onOpenDoc={(id) => openDoc(id)}
                  onOpenSplit={(id) => openDoc(id, { split: true })}
                  onCloseSplit={closeSplit}
                  onWikiLinkClick={(target, resolution) => void handleWikiLinkClick(target, resolution)}
                  onCreateLinkedNote={createLinkedNote}
                  onOpenAsset={openAsset}
                  onCreateAsset={createAsset}
                  onDailyNavigate={handleDailyNavigate}
                  onSaveExternal={(id) => void saveExternal(id)}
                  onActiveHeading={setActiveHeadingIndex}
                  onOutlineChange={handleOutlineChange}
                  jumpRequest={jumpRequest}
                  onAttachmentDropHandled={resetDropOverlay}
                />
                {splitDocLive && (
                  <JournalEditorPane
                    key={`split-${splitDocLive.id}`}
                    doc={splitDocLive}
                    content={splitContent}
                    docs={docs}
                    isAr={isAr}
                    isPrimary={false}
                    isSplit
                    mode={prefs.mode}
                    lineWrap={prefs.lineWrap}
                    directionPref={prefs.direction}
                    writingTools={prefs.writingTools}
                    dirty={Boolean(drafts[splitDocLive.id])}
                    saveState={savedStateFor(splitDocLive.id).state}
                    saveError={savedStateFor(splitDocLive.id).error}
                    resolver={resolver}
                    onContentChange={handleContentChange}
                    onTitleCommit={handleTitleCommit}
                    onSaveNow={handleSaveNow}
                    onUpdateMeta={updateMeta}
                    onOpenDoc={(id) => openDoc(id)}
                    onOpenSplit={(id) => openDoc(id, { split: true })}
                    onCloseSplit={closeSplit}
                    onWikiLinkClick={(target, resolution) => void handleWikiLinkClick(target, resolution)}
                    onCreateLinkedNote={createLinkedNote}
                    onOpenAsset={openAsset}
                    onCreateAsset={createAsset}
                    onDailyNavigate={handleDailyNavigate}
                    onSaveExternal={(id) => void saveExternal(id)}
                    onActiveHeading={() => undefined}
                    onOutlineChange={handleOutlineChange}
                    jumpRequest={null}
                    onAttachmentDropHandled={resetDropOverlay}
                  />
                )}
              </div>
            ) : (
              <div className="jv-empty">
                <span className="jv-empty-icon">
                  <NuqtaIcon name="notebook" className="w-5 h-5" />
                </span>
                <h2>{t('Start writing', 'ابدأ الكتابة')}</h2>
                <p>
                  {t(
                    'Create a Markdown note, open today’s daily note, or drop .md, .markdown and .txt files anywhere in this workspace to import them as local notes.',
                    'أنشئ ملاحظة Markdown، أو افتح ملاحظة اليوم، أو أسقط ملفات ‎.md و‎.markdown و‎.txt في أي مكان في هذه المساحة لاستيرادها كملاحظات محلية.'
                  )}
                </p>
                <div className="jv-empty-actions">
                  <button type="button" className="jv-btn jv-btn--primary" onClick={() => createDoc(null)}>
                    <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
                    {t('New note', 'ملاحظة جديدة')}
                  </button>
                  <button type="button" className="jv-btn jv-btn--ghost" onClick={() => openDaily(todayKey)}>
                    <NuqtaIcon name="calendar" className="w-3.5 h-3.5" />
                    {t("Today's note", 'ملاحظة اليوم')}
                  </button>
                  <button
                    type="button"
                    className="jv-btn jv-btn--ghost"
                    onClick={() => {
                      setImportCandidates([]);
                      setImportOpen(true);
                    }}
                  >
                    <NuqtaIcon name="upload" className="w-3.5 h-3.5" />
                    {t('Import Markdown', 'استيراد Markdown')}
                  </button>
                </div>
              </div>
            )}

            {/* ---------------------------------------------------- status bar */}
            <footer className="jv-statusbar">
              {activeDocLive && statusLabel ? (
                <>
                  <span className={statusLabel.cls} role="status" aria-live="polite">
                    {statusLabel.text}
                  </span>
                  <span>
                    {t('Words', 'الكلمات')}: {activeContent.trim() ? activeContent.trim().split(/\s+/).length : 0}
                  </span>
                  <span>
                    {t('Chars', 'الأحرف')}: {activeContent.length}
                  </span>
                  <span>{activeDocLive.contentType === 'text' ? t('Plain text', 'نص عادي') : 'Markdown'}</span>
                </>
              ) : (
                <span>{t('No note open', 'لا توجد ملاحظة مفتوحة')}</span>
              )}
              <span className="jv-statusbar-spacer" />
              <button
                type="button"
                className="jv-status-btn"
                onClick={() => patchPrefs({ lineWrap: !prefs.lineWrap })}
                title={t('Toggle source line wrapping', 'تبديل التفاف أسطر المصدر')}
                aria-pressed={prefs.lineWrap}
              >
                {t('Wrap', 'التفاف')}: {prefs.lineWrap ? t('on', 'مفعّل') : t('off', 'متوقف')}
              </button>
              <button
                type="button"
                className="jv-status-btn"
                onClick={cycleDirection}
                title={t('Document direction (Auto / RTL / LTR)', 'اتجاه المستند (تلقائي / RTL / LTR)')}
              >
                {t('Direction', 'الاتجاه')}: {directionLabels[prefs.direction][isAr ? 'ar' : 'en']}
              </button>
              {activeDocLive?.dailyDate && (
                <button
                  type="button"
                  className="jv-status-btn"
                  onClick={() => openDaily(addDaysToDateKey(activeDocLive.dailyDate as string, 0))}
                  title={t('Open this daily note', 'فتح ملاحظة اليوم هذه')}
                >
                  {activeDocLive.dailyDate}
                </button>
              )}
              <button
                type="button"
                className="jv-status-btn"
                onClick={() => setAttachmentsOpen(true)}
                title={t('Manage attachments', 'إدارة المرفقات')}
              >
                <NuqtaIcon name="image" className="w-3 h-3" /> {t('Attachments', 'المرفقات')}
              </button>
              <span title={t('Everything is stored locally on this device.', 'كل شيء محفوظ محلياً على هذا الجهاز.')}>
                {t('Local only', 'محلي فقط')}
              </span>
            </footer>
          </main>

          {rightPanelVisible && activeDocLive && (
            <>
              <div
                className="jv-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label={t('Resize side panel', 'تغيير عرض اللوحة الجانبية')}
                tabIndex={0}
                onPointerDown={(event) => startResize('right', event)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    resizeWithKeyboard('right', isAr ? -16 : 16);
                  } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    resizeWithKeyboard('right', isAr ? 16 : -16);
                  }
                }}
              />
              <JournalRightPanel
                doc={activeDocLive}
                content={activeContent}
                docs={docs}
                isAr={isAr}
                resolver={resolver}
                tab={prefs.rightPanelTab}
                onTabChange={(tab) => patchPrefs({ rightPanelTab: tab })}
                outline={outline}
                activeHeadingIndex={visibleOutline}
                onJumpToHeading={jumpToHeading}
                onOpenDoc={(id) => openDoc(id)}
                onSetFrontmatterField={(key, value) => {
                  setFrontmatterFieldForDoc(activeDocLive.id, key, value);
                }}
                onClose={() => {
                  if (isMobile) setMobileRightOpen(false);
                  else patchPrefs({ rightPanelOpen: false });
                }}
              />
            </>
          )}

          {(mobileExplorerOpen || (isMobile && rightPanelVisible)) && (
            <button
              type="button"
              className="jv-scrim is-visible"
              aria-label={t('Close panel', 'إغلاق اللوحة')}
              onClick={() => {
                setMobileExplorerOpen(false);
                setMobileRightOpen(false);
              }}
            />
          )}
        </div>
      </div>

      {dropOverlay && (
        <div className={`jv-drop-overlay ${dropOverlay.invalid ? 'is-invalid' : ''}`} role="status" aria-live="assertive">
          <NuqtaIcon name="upload" className="w-6 h-6" />
          <strong>
            {dropOverlay.invalid
              ? t('These files cannot be imported', 'لا يمكن استيراد هذه الملفات')
              : t(`Drop to import ${dropOverlay.count} item${dropOverlay.count === 1 ? '' : 's'}`, `أسقط لاستيراد ${dropOverlay.count} عنصر`)}
          </strong>
          <span>
            {t(
              'Markdown (.md, .markdown) and plain text (.txt) become editable notes. Images and PDFs dropped on the editor become attachments. Unsupported files are skipped.',
              'تُصبح ملفات Markdown ‎(.md, ‎.markdown) والنص العادي ‎(.txt) ملاحظات قابلة للتحرير. الصور وملفات PDF المُسقطة على المحرر تصبح مرفقات. تُتخطى الملفات غير المدعومة.'
            )}
          </span>
        </div>
      )}

      {/* ------------------------------------------------------------- modals */}
      <JournalImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        isAr={isAr}
        initialCandidates={importCandidates}
        runImport={runImport}
        onFinished={handleImportFinished}
      />

      <JournalAttachmentsModal
        open={attachmentsOpen}
        onClose={() => setAttachmentsOpen(false)}
        isAr={isAr}
        docs={docs}
        activeDoc={activeDocLive}
        onInsertAsset={insertAssetIntoActive}
      />

      <Modal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        title={t('Daily note template', 'قالب اليومية')}
        description={t(
          'Used when a daily note is created. {{date}} is replaced with the note date (YYYY-MM-DD).',
          'يُستخدم عند إنشاء ملاحظة يومية. يُستبدل {{date}} بتاريخ الملاحظة (YYYY-MM-DD).'
        )}
        size="md"
        closeLabel={t('Close', 'إغلاق')}
        footer={
          <div className="jv-modal-actions">
            <button type="button" className="jv-btn jv-btn--ghost" onClick={() => setTemplateOpen(false)}>
              {t('Cancel', 'إلغاء')}
            </button>
            <button
              type="button"
              className="jv-btn jv-btn--primary"
              onClick={() => {
                patchPrefs({ dailyTemplate: templateDraft });
                setTemplateOpen(false);
                feedback.success(t('Daily template saved', 'حُفظ قالب اليومية'));
              }}
            >
              {t('Save template', 'حفظ القالب')}
            </button>
          </div>
        }
      >
        <div className="jv-template-editor" dir={isAr ? 'rtl' : 'ltr'}>
          <textarea
            value={templateDraft}
            onChange={(event) => setTemplateDraft(event.target.value)}
            rows={8}
            aria-label={t('Daily note template source', 'مصدر قالب اليومية')}
            placeholder={'# {{date}}\n\n## ' + t('Focus', 'التركيز') + '\n\n## ' + t('Notes', 'ملاحظات')}
            spellCheck={false}
          />
          <p className="jv-property-empty">
            {t(
              'Placeholders: {{date}} and {{title}}. Existing daily notes keep their content.',
              'المتغيرات: {{date}} و{{title}}. تحتفظ الملاحظات اليومية الموجودة بمحتواها.'
            )}
          </p>
        </div>
      </Modal>

      <Modal
        open={Boolean(assetPreviewId)}
        onClose={() => setAssetPreviewId(null)}
        title={activeAsset?.name || t('Attachment', 'مرفق')}
        description={
          activeAsset
            ? `${activeAsset.mime} · ${Math.max(1, Math.round(activeAsset.size / 1024))} KB`
            : t('This attachment is not stored on this device.', 'هذا المرفق غير محفوظ على هذا الجهاز.')
        }
        size="lg"
        closeLabel={t('Close', 'إغلاق')}
        footer={
          <div className="jv-modal-actions">
            {activeAsset && (
              <a className="jv-btn jv-btn--ghost" href={activeAsset.dataUrl} download={activeAsset.name}>
                <NuqtaIcon name="download" className="w-3.5 h-3.5" />
                {t('Download', 'تنزيل')}
              </a>
            )}
            <button type="button" className="jv-btn jv-btn--primary" onClick={() => setAssetPreviewId(null)}>
              {t('Close', 'إغلاق')}
            </button>
          </div>
        }
      >
        <div className="jv-asset-preview" dir={isAr ? 'rtl' : 'ltr'}>
          {activeAsset ? (
            activeAsset.kind === 'image' || activeAsset.mime.startsWith('image/') ? (
              <img src={activeAsset.dataUrl} alt={activeAsset.name} />
            ) : (
              <a className="jv-btn jv-btn--primary" href={activeAsset.dataUrl} download={activeAsset.name}>
                <NuqtaIcon name="download" className="w-3.5 h-3.5" />
                {t(`Download ${activeAsset.name}`, `تنزيل ${activeAsset.name}`)}
              </a>
            )
          ) : (
            <p className="jv-property-empty">
              {t('The attachment could not be found.', 'تعذّر العثور على المرفق.')}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};
