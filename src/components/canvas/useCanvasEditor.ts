import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NuqtaStorageEngine } from '../../lib/storage';
import { dialogs, feedback } from '../ui';
import { canvasStrings, type CanvasStrings } from './strings';
import {
  addElements,
  autoSizeTextElement,
  createCanvasDocument,
  createCanvasId,
  createElementFromTool,
  createImageElement,
  findCanvas,
  groupElements,
  nowIso,
  ungroupElements,
  type CanvasDocument,
  type CanvasElement,
  type CanvasPoint,
  type CanvasSettings,
  type CanvasState,
  type CanvasStyle,
  type CanvasTool,
  type CanvasViewport
} from '../../lib/canvas/model';
import {
  fitBounds,
  panByScreen,
  screenToWorld,
  viewportCenter,
  worldToScreen,
  zoomAtScreenPoint,
  zoomToPercentage,
  type CanvasSize
} from '../../lib/canvas/camera';
import {
  boundsOfElements,
  type ResizeHandle
} from '../../lib/canvas/geometry';
import {
  alignDocumentSelection,
  deleteDocumentElements,
  distributeDocumentSelection,
  duplicateDocumentElements,
  pasteElements,
  reorderDocumentElements,
  setArrowhead,
  setElementsLocked,
  setElementsOpacity,
  translateDocumentSelection,
  updateElementStyle,
  updateTextContent,
  type AlignMode,
  type DistributeAxis
} from '../../lib/canvas/operations';
import {
  canRedo as historyCanRedo,
  canUndo as historyCanUndo,
  createHistory,
  redoHistory,
  recordHistory,
  undoHistory,
  type CanvasHistory
} from '../../lib/canvas/history';
import {
  buildAssetMap,
  renderDocumentPngBlob,
  renderDocumentSvg,
  sanitizeFileName,
  assetMissingCount
} from '../../lib/canvas/export';
import {
  createCanvasAssetFromFile,
  isCanvasMimeType,
  listCachedCanvasAssets,
  removeCanvasAsset,
  saveCanvasAsset,
  saveCanvasAssets,
  type CanvasAssetRecord
} from '../../lib/canvas/assets';
import {
  downloadBlob,
  downloadTextFile,
  parseCanvasFile,
  parseClipboard,
  prepareImportedDocument,
  readFileText,
  serializeCanvasFile,
  serializeClipboard,
  hasCanvasFileExtension
} from '../../lib/canvas/io';
import type { CanvasThemeMode } from '../../lib/canvas/palette';

export type SaveStatus = 'saved' | 'saving' | 'failed';

export interface ApplyDocOptions {
  history?: boolean;
  before?: CanvasElement[];
  touch?: boolean;
}

function uniqueTitle(base: string, existing: CanvasDocument[]): string {
  const titles = new Set(existing.map((doc) => doc.title));
  let candidate = base;
  let n = 2;
  while (titles.has(candidate)) {
    candidate = `${base} ${n}`;
    n += 1;
  }
  return candidate;
}

function inferFileMime(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.json')) return 'application/json';
  return '';
}

export interface CanvasEditorOptions {
  isAr: boolean;
  canvasTheme: CanvasThemeMode;
}

export function useCanvasEditor({ isAr, canvasTheme }: CanvasEditorOptions) {
  const strings: CanvasStrings = useMemo(() => canvasStrings(isAr), [isAr]);
  const [state, setState] = useState<CanvasState>(() => NuqtaStorageEngine.getCanvasState());
  const stateRef = useRef(state);
  const commitState = useCallback((next: CanvasState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const currentDoc = useCallback((): CanvasDocument | null => findCanvas(stateRef.current), []);

  const doc = useMemo(() => findCanvas(state), [state]);

  /* ------------------------------------------------------------- selection */
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedIdsRef = useRef<string[]>([]);
  const updateSelection = useCallback((next: string[] | ((prev: string[]) => string[])) => {
    const value = typeof next === 'function' ? next(selectedIdsRef.current) : next;
    selectedIdsRef.current = value;
    setSelectedIds(value);
  }, []);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedElements = useMemo(
    () => (doc ? doc.elements.filter((el) => selectedSet.has(el.id)) : []),
    [doc, selectedSet]
  );

  /* ------------------------------------------------------------------ tools */
  const [tool, setToolState] = useState<CanvasTool>('select');
  const toolRef = useRef<CanvasTool>('select');
  const setTool = useCallback((next: CanvasTool) => {
    toolRef.current = next;
    setToolState(next);
  }, []);

  const [currentStyle, setCurrentStyle] = useState<CanvasStyle>(() => ({
    stroke: 'ink',
    fill: 'none',
    strokeWidth: 2,
    strokeStyle: 'solid',
    fontFamily: 'sans',
    fontSize: 18,
    textAlign: 'left',
    roughness: 0
  }));

  /* ---------------------------------------------------------- history (undo) */
  const historiesRef = useRef<Map<string, CanvasHistory>>(new Map());
  const [historyTick, setHistoryTick] = useState(0);
  const bumpHistory = useCallback(() => setHistoryTick((tick) => tick + 1), []);

  const pushHistory = useCallback(
    (docId: string, before: CanvasElement[]) => {
      const hist = historiesRef.current.get(docId) ?? createHistory();
      const next = recordHistory(hist, before);
      if (next !== hist) {
        historiesRef.current.set(docId, next);
        bumpHistory();
      }
    },
    [bumpHistory]
  );

  /* -------------------------------------------------------- doc transactions */
  const applyDoc = useCallback(
    (
      updater: (doc: CanvasDocument) => CanvasDocument,
      options: ApplyDocOptions = {}
    ): CanvasDocument | null => {
      const current = stateRef.current;
      const active = findCanvas(current);
      if (!active) return null;
      const nextDoc = updater(active);
      if (nextDoc === active) return active;
      if (options.history !== false && nextDoc.elements !== active.elements) {
        pushHistory(active.id, options.before ?? active.elements);
      }
      const touch = options.touch !== false;
      const now = nowIso();
      const finalDoc = touch
        ? { ...nextDoc, updatedAt: now }
        : { ...nextDoc, updatedAt: active.updatedAt };
      const nextState: CanvasState = {
        ...current,
        canvases: current.canvases.map((d) => (d.id === active.id ? finalDoc : d)),
        updatedAt: touch ? now : current.updatedAt
      };
      commitState(nextState);
      return finalDoc;
    },
    [commitState, pushHistory]
  );

  const gestureRef = useRef<{ docId: string; before: CanvasElement[] } | null>(null);
  const beginGesture = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    // A held key (e.g. the opacity slider) can fire several keydowns before one
    // keyup; keep the original scene so undo reverts the whole gesture.
    if (gestureRef.current && gestureRef.current.docId === active.id) return;
    gestureRef.current = { docId: active.id, before: active.elements };
  }, [currentDoc]);
  const endGesture = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) return;
    const active = currentDoc();
    if (!active || active.id !== gesture.docId) return;
    if (active.elements === gesture.before) return;
    pushHistory(active.id, gesture.before);
  }, [currentDoc, pushHistory]);
  const cancelGesture = useCallback(() => {
    gestureRef.current = null;
  }, []);

  /* ------------------------------------------------------------ in-place edit */
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  const editingIsNewRef = useRef(false);
  const [draft, setDraft] = useState('');
  const draftRef = useRef('');

  const setDraftValue = useCallback((value: string) => {
    draftRef.current = value;
    setDraft(value);
  }, []);

  const clearEditing = useCallback(() => {
    editingIdRef.current = null;
    editingIsNewRef.current = false;
    draftRef.current = '';
    setEditingId(null);
    setDraft('');
  }, []);

  const beginEditing = useCallback(
    (id: string, isNew = false) => {
      const active = currentDoc();
      const el = active?.elements.find((item) => item.id === id);
      if (!el || (el.type !== 'text' && el.type !== 'sticky') || el.locked) return;
      editingIdRef.current = id;
      editingIsNewRef.current = isNew;
      draftRef.current = el.text;
      setEditingId(id);
      setDraft(el.text);
      updateSelection([id]);
    },
    [currentDoc, updateSelection]
  );

  const preCreateElementsRef = useRef<CanvasElement[] | null>(null);

  const finishEditing = useCallback(
    (value: string) => {
      const id = editingIdRef.current;
      if (!id) return;
      const isNew = editingIsNewRef.current;
      clearEditing();
      const active = currentDoc();
      const el = active?.elements.find((item) => item.id === id);
      if (!active || !el) {
        preCreateElementsRef.current = null;
        return;
      }
      if (el.type !== 'text' && el.type !== 'sticky') {
        preCreateElementsRef.current = null;
        return;
      }

      if (el.type === 'text' && value.trim().length === 0) {
        applyDoc(
          (d) => ({ ...d, elements: d.elements.filter((item) => item.id !== id), updatedAt: nowIso() }),
          { history: false }
        );
        preCreateElementsRef.current = null;
        updateSelection((prev) => prev.filter((item) => item !== id));
        return;
      }
      if (isNew) {
        const before = preCreateElementsRef.current;
        preCreateElementsRef.current = null;
        if (value === el.text) {
          // The element already exists (created without a history step); record
          // its creation now so one undo removes a freshly placed empty note.
          if (before) pushHistory(active.id, before);
          return;
        }
        applyDoc((d) => updateTextContent(d, id, value), before ? { before } : {});
        return;
      }
      if (value === el.text) return;
      applyDoc((d) => updateTextContent(d, id, value));
    },
    [applyDoc, clearEditing, currentDoc, pushHistory, updateSelection]
  );

  /** Create a fresh text or sticky element at a world point and open it for typing.
   *  The creation is deliberately not a history step on its own: the commit that
   *  ends the first edit records one entry from the pre-creation scene. */
  const startNewText = useCallback(
    (kind: 'text' | 'sticky', world: CanvasPoint): string | null => {
      const active = currentDoc();
      if (!active) return null;
      const style: Partial<CanvasStyle> =
        kind === 'sticky'
          ? { ...currentStyle, stroke: 'ink', fill: currentStyle.fill === 'none' ? 'amber' : currentStyle.fill }
          : { ...currentStyle, fill: 'none' };
      const el =
        kind === 'sticky'
          ? createElementFromTool('sticky', world.x, world.y, 220, 170, style)
          : createElementFromTool('text', world.x, world.y - 12, 260, 48, style);
      if (!el) return null;
      preCreateElementsRef.current = active.elements;
      applyDoc((d) => addElements(d, [el]), { history: false });
      beginEditing(el.id, true);
      return el.id;
    },
    [applyDoc, beginEditing, currentDoc, currentStyle]
  );

  const commitEditingIfAny = useCallback(() => {
    if (!editingIdRef.current) return;
    finishEditing(draftRef.current);
  }, [finishEditing]);

  /* ------------------------------------------------------------ persistence */
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const saveTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setSaveStatus('saving');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const ok = NuqtaStorageEngine.saveCanvasState(stateRef.current);
      setSaveStatus(ok ? 'saved' : 'failed');
    }, 260);
  }, [state]);
  useEffect(() => {
    const flush = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      NuqtaStorageEngine.saveCanvasState(stateRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, []);

  /* ------------------------------------------------------- document library */
  const addCanvas = useCallback((): string => {
    const current = stateRef.current;
    const now = nowIso();
    const newDoc = createCanvasDocument(uniqueTitle(strings.untitledCanvas, current.canvases), now);
    commitState({
      ...current,
      canvases: [...current.canvases, newDoc],
      activeCanvasId: newDoc.id,
      updatedAt: now
    });
    historiesRef.current.set(newDoc.id, createHistory());
    updateSelection([]);
    clearEditing();
    setTool('select');
    bumpHistory();
    return newDoc.id;
  }, [bumpHistory, clearEditing, commitState, setTool, strings, updateSelection]);

  const openCanvas = useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current.canvases.some((d) => d.id === id) || current.activeCanvasId === id) return;
      commitState({ ...current, activeCanvasId: id });
      updateSelection([]);
      clearEditing();
      gestureRef.current = null;
      setTool('select');
    },
    [clearEditing, commitState, setTool, updateSelection]
  );

  const renameCanvas = useCallback(
    (id: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const current = stateRef.current;
      const target = current.canvases.find((d) => d.id === id);
      if (!target || target.title === trimmed) return;
      const now = nowIso();
      commitState({
        ...current,
        canvases: current.canvases.map((d) =>
          d.id === id ? { ...d, title: trimmed, updatedAt: now } : d
        ),
        updatedAt: now
      });
      feedback.success(strings.canvasRenamed);
    },
    [commitState, strings]
  );

  const updateTitle = useCallback(
    (title: string) => {
      const trimmed = title.trim();
      const active = currentDoc();
      if (!active || !trimmed || active.title === trimmed) return;
      renameCanvas(active.id, trimmed);
    },
    [currentDoc, renameCanvas]
  );

  const deleteCanvas = useCallback(
    async (id: string) => {
      const target = stateRef.current.canvases.find((d) => d.id === id);
      if (!target) return;
      const confirmed = await dialogs.confirm({
        title: strings.deleteTitle,
        description: strings.deleteDesc(target.title || strings.untitledCanvas),
        confirmLabel: strings.deleteConfirm,
        tone: 'danger',
        icon: 'trash'
      });
      if (!confirmed) return;
      const current = stateRef.current;
      if (!current.canvases.some((d) => d.id === id)) return;
      const remaining = current.canvases.filter((d) => d.id !== id);
      const nextActive = current.activeCanvasId === id ? (remaining[0]?.id ?? '') : current.activeCanvasId;
      commitState({ ...current, canvases: remaining, activeCanvasId: nextActive, updatedAt: nowIso() });
      historiesRef.current.delete(id);
      if (current.activeCanvasId === id) {
        updateSelection([]);
        clearEditing();
        setTool('select');
      }
      // Remove image assets no remaining canvas refers to.
      const used = new Set<string>();
      for (const canvas of remaining) {
        for (const el of canvas.elements) if (el.type === 'image') used.add(el.assetId);
      }
      for (const asset of listCachedCanvasAssets()) {
        if (!used.has(asset.id)) void removeCanvasAsset(asset.id);
      }
      feedback.success(strings.canvasDeleted);
    },
    [clearEditing, commitState, setTool, strings, updateSelection]
  );

  /* ------------------------------------------------------------- history ops */
  const canUndo = historyCanUndo(historiesRef.current.get(doc?.id ?? '') ?? createHistory());
  const canRedo = historyCanRedo(historiesRef.current.get(doc?.id ?? '') ?? createHistory());
  // historyTick is read so React re-renders when a stack changes.
  void historyTick;

  const undo = useCallback(() => {
    commitEditingIfAny();
    const current = stateRef.current;
    const active = findCanvas(current);
    if (!active) return;
    const hist = historiesRef.current.get(active.id) ?? createHistory();
    const result = undoHistory(hist, active.elements);
    if (!result) return;
    historiesRef.current.set(active.id, result.history);
    bumpHistory();
    const now = nowIso();
    commitState({
      ...current,
      canvases: current.canvases.map((d) =>
        d.id === active.id ? { ...d, elements: result.elements, updatedAt: now } : d
      ),
      updatedAt: now
    });
    const alive = new Set(result.elements.map((el) => el.id));
    updateSelection((prev) => prev.filter((id) => alive.has(id)));
  }, [bumpHistory, commitEditingIfAny, commitState, updateSelection]);

  const redo = useCallback(() => {
    commitEditingIfAny();
    const current = stateRef.current;
    const active = findCanvas(current);
    if (!active) return;
    const hist = historiesRef.current.get(active.id) ?? createHistory();
    const result = redoHistory(hist, active.elements);
    if (!result) return;
    historiesRef.current.set(active.id, result.history);
    bumpHistory();
    const now = nowIso();
    commitState({
      ...current,
      canvases: current.canvases.map((d) =>
        d.id === active.id ? { ...d, elements: result.elements, updatedAt: now } : d
      ),
      updatedAt: now
    });
    const alive = new Set(result.elements.map((el) => el.id));
    updateSelection((prev) => prev.filter((id) => alive.has(id)));
  }, [bumpHistory, commitEditingIfAny, commitState, updateSelection]);

  /* -------------------------------------------------------------- view / camera */
  const [surfaceSize, setSurfaceSizeState] = useState<CanvasSize>({ width: 960, height: 620 });
  const setSurfaceSize = useCallback((next: CanvasSize) => {
    setSurfaceSizeState((prev) =>
      Math.abs(prev.width - next.width) < 0.5 && Math.abs(prev.height - next.height) < 0.5 ? prev : next
    );
  }, []);

  const setViewport = useCallback(
    (viewport: CanvasViewport) => {
      applyDoc((d) => ({ ...d, viewport }), { history: false, touch: false });
    },
    [applyDoc]
  );

  const zoomBy = useCallback(
    (factor: number, anchorScreen?: CanvasPoint) => {
      const active = currentDoc();
      if (!active) return;
      const anchor = anchorScreen ?? { x: surfaceSize.width / 2, y: surfaceSize.height / 2 };
      setViewport(zoomAtScreenPoint(active.viewport, anchor, active.viewport.zoom * factor));
    },
    [currentDoc, setViewport, surfaceSize]
  );

  const panViewport = useCallback(
    (dx: number, dy: number) => {
      const active = currentDoc();
      if (!active) return;
      setViewport(panByScreen(active.viewport, dx, dy));
    },
    [currentDoc, setViewport]
  );

  const zoomToPercent = useCallback(
    (percent: number) => {
      const active = currentDoc();
      if (!active) return;
      setViewport(zoomToPercentage(active.viewport, surfaceSize, percent / 100));
    },
    [currentDoc, setViewport, surfaceSize]
  );

  const resetView = useCallback(() => {
    setViewport({ x: -surfaceSize.width / 2, y: -surfaceSize.height / 2, zoom: 1 });
  }, [setViewport, surfaceSize]);

  const fitContent = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    const bounds = boundsOfElements(active.elements);
    if (!bounds) {
      resetView();
      return;
    }
    setViewport(fitBounds(bounds, surfaceSize, 64, 1));
  }, [currentDoc, resetView, setViewport, surfaceSize]);

  const zoomToSelection = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    const ids = new Set(selectedIdsRef.current);
    const bounds = boundsOfElements(active.elements.filter((el) => ids.has(el.id)));
    if (!bounds) return;
    setViewport(fitBounds(bounds, surfaceSize, 80, 2));
  }, [currentDoc, setViewport, surfaceSize]);

  const centerOnWorld = useCallback(
    (world: CanvasPoint) => {
      const active = currentDoc();
      if (!active) return;
      setViewport({
        ...active.viewport,
        x: world.x - surfaceSize.width / (2 * active.viewport.zoom),
        y: world.y - surfaceSize.height / (2 * active.viewport.zoom)
      });
    },
    [currentDoc, setViewport, surfaceSize]
  );

  const patchSettings = useCallback(
    (patch: Partial<CanvasSettings>) => {
      applyDoc((d) => ({ ...d, settings: { ...d.settings, ...patch } }), { history: false, touch: false });
    },
    [applyDoc]
  );

  /* ------------------------------------------------------------------- style */
  const patchStyle = useCallback(
    (patch: Partial<CanvasStyle>) => {
      setCurrentStyle((prev) => ({ ...prev, ...patch }));
      commitEditingIfAny();
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      applyDoc((d) => updateElementStyle(d, ids, patch));
    },
    [applyDoc, commitEditingIfAny]
  );

  const setRectCornerRadius = useCallback(
    (rounded: boolean) => {
      commitEditingIfAny();
      const ids = new Set(selectedIdsRef.current);
      if (ids.size === 0) return;
      applyDoc((d) => {
        let changed = false;
        const elements = d.elements.map((el) => {
          if (!ids.has(el.id) || el.type !== 'rect') return el;
          const nextRadius = rounded ? Math.min(18, Math.min(el.width, el.height) / 4) : 0;
          if ((el.cornerRadius ?? 0) === nextRadius) return el;
          changed = true;
          return { ...el, cornerRadius: nextRadius };
        });
        return changed ? { ...d, elements, updatedAt: nowIso() } : d;
      });
    },
    [applyDoc, commitEditingIfAny]
  );

  /* ----------------------------------------------------------- selection ops */
  const selectAll = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    updateSelection(active.elements.filter((el) => !el.locked).map((el) => el.id));
  }, [currentDoc, updateSelection]);

  const clearSelection = useCallback(() => {
    updateSelection([]);
  }, [updateSelection]);

  const deleteSelection = useCallback(() => {
    commitEditingIfAny();
    const active = currentDoc();
    if (!active) return;
    const ids = new Set(selectedIdsRef.current);
    const removable = active.elements.filter((el) => ids.has(el.id) && !el.locked).map((el) => el.id);
    if (removable.length === 0) return;
    applyDoc((d) => deleteDocumentElements(d, removable));
    updateSelection([]);
  }, [applyDoc, commitEditingIfAny, currentDoc, updateSelection]);

  const duplicateSelection = useCallback(() => {
    commitEditingIfAny();
    const active = currentDoc();
    if (!active || selectedIdsRef.current.length === 0) return;
    const result = duplicateDocumentElements(active, selectedIdsRef.current, 24);
    if (result.newIds.length === 0) return;
    applyDoc(() => result.doc, { before: active.elements });
    updateSelection(result.newIds);
    setTool('select');
  }, [applyDoc, commitEditingIfAny, currentDoc, setTool, updateSelection]);

  /* ---------------------------------------------------------------- clipboard */
  const internalClipboardRef = useRef<{ elements: CanvasElement[]; assets: CanvasAssetRecord[] } | null>(null);
  const pasteCounterRef = useRef(0);

  const copySelection = useCallback(
    (silent = false): boolean => {
      const active = currentDoc();
      if (!active) return false;
      const ids = new Set(selectedIdsRef.current);
      const elements = active.elements.filter((el) => ids.has(el.id));
      if (elements.length === 0) {
        if (!silent) feedback.info(strings.nothingToCopy);
        return false;
      }
      const text = serializeClipboard(elements, listCachedCanvasAssets());
      const parsed = parseClipboard(text);
      internalClipboardRef.current = parsed
        ? { elements: parsed.elements, assets: parsed.assets }
        : { elements, assets: [] };
      pasteCounterRef.current = 0;
      try {
        if (
          typeof navigator !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.writeText === 'function'
        ) {
          void navigator.clipboard.writeText(text).catch(() => undefined);
        }
      } catch {
        /* OS clipboard is best-effort; the in-app clipboard still works */
      }
      if (!silent) feedback.success(strings.copied);
      return true;
    },
    [currentDoc, strings]
  );

  const pasteData = useCallback(
    (elements: CanvasElement[], assets: CanvasAssetRecord[]): boolean => {
      if (elements.length === 0) return false;
      if (assets.length > 0) void saveCanvasAssets(assets);
      if (!findCanvas(stateRef.current)) addCanvas();
      const active = currentDoc();
      if (!active) return false;
      pasteCounterRef.current += 1;
      const offset = 24 * Math.min(pasteCounterRef.current, 12);
      let newIds: string[] = [];
      const pastedDoc = applyDoc((d) => {
        const result = pasteElements(d, elements, offset, offset);
        newIds = result.newIds;
        return result.doc;
      });
      if (!pastedDoc || newIds.length === 0) return false;
      updateSelection(newIds);
      setTool('select');
      feedback.success(strings.pasted);
      return true;
    },
    [addCanvas, applyDoc, currentDoc, setTool, strings, updateSelection]
  );

  const pasteFromInternal = useCallback((): boolean => {
    const payload = internalClipboardRef.current;
    if (!payload) return false;
    return pasteData(payload.elements, payload.assets);
  }, [pasteData]);

  const pasteText = useCallback(
    (text: string): boolean => {
      if (!text) return false;
      const clip = parseClipboard(text);
      if (clip && clip.elements.length > 0) {
        pasteCounterRef.current = 0;
        return pasteData(clip.elements, clip.assets);
      }
      const parsed = parseCanvasFile(text);
      if (parsed.ok && parsed.file.document.elements.length > 0) {
        pasteCounterRef.current = 0;
        return pasteData(parsed.file.document.elements, parsed.file.assets);
      }
      const trimmed = text.trim();
      if (!trimmed) return false;
      // Don't turn a malformed JSON document into a giant text box.
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) return false;
      const active = currentDoc();
      if (!active) return false;
      const center = viewportCenter(active.viewport, surfaceSize);
      const base = createElementFromTool('text', center.x - 130, center.y - 24, 260, 48, {
        ...currentStyle,
        fill: 'none'
      });
      if (!base || base.type !== 'text') return false;
      const el = autoSizeTextElement({ ...base, text });
      applyDoc((d) => addElements(d, [el]));
      updateSelection([el.id]);
      setTool('select');
      feedback.success(strings.pasted);
      return true;
    },
    [applyDoc, currentDoc, currentStyle, setTool, strings, surfaceSize, updateSelection]
  );

  const cutSelection = useCallback(() => {
    if (!copySelection(true)) return;
    deleteSelection();
  }, [copySelection, deleteSelection]);

  /* ---------------------------------------------------------------- arrange */
  const reorderSelection = useCallback(
    (action: 'forward' | 'backward' | 'front' | 'back') => {
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      applyDoc((d) => reorderDocumentElements(d, ids, action));
    },
    [applyDoc]
  );

  const groupSelection = useCallback(() => {
    const ids = selectedIdsRef.current;
    if (ids.length < 2) return;
    applyDoc((d) => {
      const result = groupElements(d, ids);
      return result.doc;
    });
  }, [applyDoc]);

  const ungroupSelection = useCallback(() => {
    const ids = selectedIdsRef.current;
    if (ids.length === 0) return;
    applyDoc((d) => ungroupElements(d, ids));
  }, [applyDoc]);

  const alignSelection = useCallback(
    (mode: AlignMode) => {
      const ids = selectedIdsRef.current;
      if (ids.length < 2) return;
      applyDoc((d) => alignDocumentSelection(d, ids, mode));
    },
    [applyDoc]
  );

  const distributeSelection = useCallback(
    (axis: DistributeAxis) => {
      const ids = selectedIdsRef.current;
      if (ids.length < 3) return;
      applyDoc((d) => distributeDocumentSelection(d, ids, axis));
    },
    [applyDoc]
  );

  const lockSelection = useCallback(
    (locked: boolean) => {
      commitEditingIfAny();
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      applyDoc((d) => setElementsLocked(d, ids, locked));
    },
    [applyDoc, commitEditingIfAny]
  );

  const applySelectionOpacity = useCallback(
    (opacity: number, live = false) => {
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      applyDoc((d) => setElementsOpacity(d, ids, opacity), { history: !live });
    },
    [applyDoc]
  );

  const applyArrowhead = useCallback(
    (mode: 'none' | 'end' | 'both') => {
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      applyDoc((d) => setArrowhead(d, ids, mode));
    },
    [applyDoc]
  );

  const nudgeSelection = useCallback(
    (dx: number, dy: number) => {
      const ids = selectedIdsRef.current;
      if (ids.length === 0) return;
      commitEditingIfAny();
      applyDoc((d) => translateDocumentSelection(d, ids, dx, dy));
    },
    [applyDoc, commitEditingIfAny]
  );

  /* ------------------------------------------------------------------ images */
  const addImageFile = useCallback(
    async (file: File, worldPoint?: CanvasPoint): Promise<boolean> => {
      const prepared = inferFileMime(file) && !file.type ? new File([file], file.name, { type: inferFileMime(file) }) : file;
      const result = await createCanvasAssetFromFile(prepared);
      if ('error' in result) {
        const code = result.error;
        feedback.error(
          code === 'too_large'
            ? strings.imageTooLarge
            : code === 'unsupported_type'
              ? strings.imageUnsupported
              : code === 'invalid_image'
                ? strings.imageInvalid
                : strings.imageUnreadable
        );
        return false;
      }
      const asset = result.asset;
      await saveCanvasAsset(asset);
      if (!findCanvas(stateRef.current)) addCanvas();
      const active = currentDoc();
      if (!active) return false;
      const scale = Math.min(1, 360 / asset.width, 320 / asset.height);
      const width = Math.max(48, Math.round(asset.width * scale));
      const height = Math.max(48, Math.round(asset.height * scale));
      const point = worldPoint ?? viewportCenter(active.viewport, surfaceSize);
      const el = createImageElement(point.x - width / 2, point.y - height / 2, asset.id, width, height, asset.name);
      applyDoc((d) => addElements(d, [el]));
      updateSelection([el.id]);
      setTool('select');
      feedback.success(strings.imageAdded);
      return true;
    },
    [addCanvas, applyDoc, currentDoc, setTool, strings, surfaceSize, updateSelection]
  );

  const importCanvasFile = useCallback(
    async (file: File): Promise<boolean> => {
      let text = '';
      try {
        text = await readFileText(file);
      } catch {
        feedback.error(strings.importReadFailed);
        return false;
      }
      const parsed = parseCanvasFile(text);
      if (!parsed.ok) {
        const message =
          parsed.error === 'invalid_json'
            ? strings.importInvalidJson
            : parsed.error === 'not_nuqta_canvas'
              ? strings.importNotCanvas
              : parsed.error === 'unsupported_version'
                ? strings.importUnsupportedVersion
                : parsed.error === 'invalid_document'
                  ? strings.importInvalidDocument
                  : strings.importInvalidAssets;
        feedback.error(message);
        return false;
      }
      if (parsed.file.assets.length > 0) await saveCanvasAssets(parsed.file.assets);
      const current = stateRef.current;
      const now = nowIso();
      const baseTitle = parsed.file.document.title.trim() || strings.untitledCanvas;
      const imported = prepareImportedDocument(parsed.file.document, createCanvasId('canvas'), now);
      const docWithTitle: CanvasDocument = { ...imported, title: uniqueTitle(baseTitle, current.canvases) };
      commitState({
        ...current,
        canvases: [...current.canvases, docWithTitle],
        activeCanvasId: docWithTitle.id,
        updatedAt: now
      });
      historiesRef.current.set(docWithTitle.id, createHistory());
      updateSelection([]);
      clearEditing();
      setTool('select');
      feedback.success(strings.importSuccess);
      return true;
    },
    [clearEditing, commitState, setTool, strings, updateSelection]
  );

  const addFiles = useCallback(
    async (files: File[], worldPoint?: CanvasPoint): Promise<void> => {
      let imageIndex = 0;
      for (const raw of files) {
        const mime = inferFileMime(raw);
        const file = raw.type ? raw : mime ? new File([raw], raw.name, { type: mime }) : raw;
        if (hasCanvasFileExtension(raw.name) || mime === 'application/json') {
          await importCanvasFile(file);
          continue;
        }
        if (isCanvasMimeType(file.type)) {
          const point = worldPoint ? { x: worldPoint.x + imageIndex * 26, y: worldPoint.y + imageIndex * 26 } : undefined;
          await addImageFile(file, point);
          imageIndex += 1;
          continue;
        }
        if (!raw.name.toLowerCase().match(/\.(png|jpe?g|webp|gif|svg)$/)) {
          feedback.error(strings.imageUnsupported);
        }
      }
    },
    [addImageFile, importCanvasFile, strings]
  );

  /* ------------------------------------------------------------------ export */
  const exportPng = useCallback(async () => {
    const active = currentDoc();
    if (!active) return;
    if (active.elements.length === 0) {
      feedback.warning(strings.exportEmpty);
      return;
    }
    const cached = listCachedCanvasAssets();
    const assets = buildAssetMap(cached);
    const missing = assetMissingCount(active, assets);
    if (missing > 0) feedback.warning(strings.exportMissingImages(missing));
    try {
      const blob = await renderDocumentPngBlob(active, { theme: canvasTheme, assets });
      if (!blob || !downloadBlob(blob, `${sanitizeFileName(active.title)}.png`)) {
        feedback.error(strings.exportFailed);
        return;
      }
      feedback.success(strings.exportedPng);
    } catch {
      feedback.error(strings.exportFailed);
    }
  }, [canvasTheme, currentDoc, strings]);

  const exportSvg = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    if (active.elements.length === 0) {
      feedback.warning(strings.exportEmpty);
      return;
    }
    const cached = listCachedCanvasAssets();
    const missing = assetMissingCount(active, buildAssetMap(cached));
    if (missing > 0) feedback.warning(strings.exportMissingImages(missing));
    try {
      const svg = renderDocumentSvg(active, { theme: canvasTheme, assetsList: cached });
      if (!downloadTextFile(svg, `${sanitizeFileName(active.title)}.svg`, 'image/svg+xml')) {
        feedback.error(strings.exportFailed);
        return;
      }
      feedback.success(strings.exportedSvg);
    } catch {
      feedback.error(strings.exportFailed);
    }
  }, [canvasTheme, currentDoc, strings]);

  const exportJson = useCallback(() => {
    const active = currentDoc();
    if (!active) return;
    try {
      const text = serializeCanvasFile(active, listCachedCanvasAssets());
      if (!downloadTextFile(text, `${sanitizeFileName(active.title)}.nuqta-canvas.json`, 'application/json')) {
        feedback.error(strings.exportFailed);
        return;
      }
      feedback.success(strings.exportedJson);
    } catch {
      feedback.error(strings.exportFailed);
    }
  }, [currentDoc, strings]);

  /* ------------------------------------------------------------------ misc */
  const [minimapOpen, setMinimapOpen] = useState(true);

  const screenToWorldAt = useCallback(
    (screen: CanvasPoint): CanvasPoint => {
      const active = currentDoc();
      return active ? screenToWorld(active.viewport, screen) : screen;
    },
    [currentDoc]
  );

  const worldToScreenAt = useCallback(
    (world: CanvasPoint): CanvasPoint => {
      const active = currentDoc();
      return active ? worldToScreen(active.viewport, world) : world;
    },
    [currentDoc]
  );

  return {
    strings,
    state,
    doc,
    currentDoc,
    applyDoc,
    beginGesture,
    endGesture,
    cancelGesture,
    selectedIds,
    selectedSet,
    selectedElements,
    updateSelection,
    clearSelection,
    selectAll,
    tool,
    setTool,
    currentStyle,
    patchStyle,
    setRectCornerRadius,
    editingId,
    draft,
    setDraftValue,
    beginEditing,
    startNewText,
    finishEditing,
    commitEditingIfAny,
    canUndo,
    canRedo,
    undo,
    redo,
    saveStatus,
    surfaceSize,
    setSurfaceSize,
    setViewport,
    zoomBy,
    panViewport,
    zoomToPercent,
    resetView,
    fitContent,
    zoomToSelection,
    centerOnWorld,
    patchSettings,
    addCanvas,
    openCanvas,
    renameCanvas,
    updateTitle,
    deleteCanvas,
    deleteSelection,
    duplicateSelection,
    copySelection,
    cutSelection,
    pasteFromInternal,
    pasteText,
    reorderSelection,
    groupSelection,
    ungroupSelection,
    alignSelection,
    distributeSelection,
    lockSelection,
    applySelectionOpacity,
    applyArrowhead,
    nudgeSelection,
    addImageFile,
    importCanvasFile,
    addFiles,
    exportPng,
    exportSvg,
    exportJson,
    minimapOpen,
    setMinimapOpen,
    isAr,
    canvasTheme,
    screenToWorldAt,
    worldToScreenAt
  };
}

export type CanvasEditor = ReturnType<typeof useCanvasEditor>;
