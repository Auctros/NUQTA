import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JournalDocument, JournalFolder } from '../../types';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { NuqtaSelect } from '../ui';
import { ContextMenu, type ContextMenuItem } from '../motion/ContextMenu';
import {
  buildFolderTree,
  folderPath,
  folderSubtreeIds,
  searchJournalDocuments,
  type JournalFolderNode,
  type JournalSearchFilters
} from '../../lib/journal/model';
import { INTERNAL_DOC_DRAG_MIME } from '../../lib/journal/importer';

export type JournalExplorerView = 'all' | 'favorites' | 'daily' | 'recent' | 'trash';
const FOLDER_DRAG_MIME = 'application/x-nuqta-journal-folder';

export interface JournalExplorerProps {
  docs: JournalDocument[];
  folders: JournalFolder[];
  activeDocId: string | null;
  isAr: boolean;
  todayKey: string;
  expandedFolders: string[];
  mobileOpen: boolean;
  onExpandedFoldersChange: (ids: string[]) => void;
  dirtyDocIds: Set<string>;
  onOpenDoc: (id: string) => void;
  onOpenDocSplit: (id: string) => void;
  onCreateDoc: (folderId: string | null) => void;
  onCreateFolder: (parentId: string | null) => void;
  onRenameDoc: (doc: JournalDocument) => void;
  onRenameFolder: (folder: JournalFolder) => void;
  onDeleteDoc: (doc: JournalDocument) => void;
  onRestoreDoc: (doc: JournalDocument) => void;
  onPurgeDoc: (doc: JournalDocument) => void;
  onEmptyTrash: () => void;
  onDeleteFolder: (folder: JournalFolder) => void;
  onMoveDoc: (docId: string, folderId: string | null) => void;
  onMoveFolder: (folderId: string, parentId: string | null) => void;
  onDropDocOnDoc: (dragId: string, targetId: string, position: 'before' | 'after') => void;
  onToggleFavorite: (doc: JournalDocument) => void;
  onTogglePin: (doc: JournalDocument) => void;
  onExportDoc: (doc: JournalDocument) => void;
  onOpenImport: () => void;
  onOpenDaily: (dateKey: string) => void;
  onOpenExternalVault: () => void;
  onOpenExternalFile: () => void;
  onOpenAttachments: () => void;
}

function docIconName(doc: JournalDocument): IconName {
  if (doc.dailyDate) return 'calendar';
  if (doc.contentType === 'text') return 'text';
  if (doc.externalFileMetadata) return 'upload';
  return 'notebook';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightSnippet(text: string, query: string): React.ReactNode {
  const rawTokens = query.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) return text;
  const regex = new RegExp(`(${rawTokens.map(escapeRegExp).join('|')})`, 'gi');
  const lowerTokens = new Set(rawTokens.map((token) => token.toLowerCase()));
  const parts = text.split(regex);
  return parts.map((part, index) =>
    lowerTokens.has(part.toLowerCase()) ? <mark key={index}>{part}</mark> : <React.Fragment key={index}>{part}</React.Fragment>
  );
}

function sortDocs(docs: JournalDocument[]): JournalDocument[] {
  return [...docs].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export const JournalExplorer: React.FC<JournalExplorerProps> = ({
  docs,
  folders,
  activeDocId,
  isAr,
  todayKey,
  expandedFolders,
  mobileOpen,
  onExpandedFoldersChange,
  dirtyDocIds,
  onOpenDoc,
  onOpenDocSplit,
  onCreateDoc,
  onCreateFolder,
  onRenameDoc,
  onRenameFolder,
  onDeleteDoc,
  onRestoreDoc,
  onPurgeDoc,
  onEmptyTrash,
  onDeleteFolder,
  onMoveDoc,
  onMoveFolder,
  onDropDocOnDoc,
  onToggleFavorite,
  onTogglePin,
  onExportDoc,
  onOpenImport,
  onOpenDaily,
  onOpenExternalVault,
  onOpenExternalFile,
  onOpenAttachments
}) => {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<JournalExplorerView>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [folderFilter, setFolderFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'markdown' | 'text' | 'daily' | 'external'>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [dragDocId, setDragDocId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const expandedSet = useMemo(() => new Set(expandedFolders), [expandedFolders]);
  const toggleFolder = useCallback(
    (id: string) => {
      const next = new Set(expandedSet);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onExpandedFoldersChange([...next]);
    },
    [expandedSet, onExpandedFoldersChange]
  );

  const activeDocs = useMemo(() => docs.filter((doc) => !doc.deletedAt && !doc.archivedAt), [docs]);
  const trashDocs = useMemo(() => docs.filter((doc) => doc.deletedAt), [docs]);
  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  const allFoldersFlat = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    const walk = (nodes: JournalFolderNode[], prefix: string) => {
      for (const node of nodes) {
        const label = prefix ? `${prefix} / ${node.folder.name}` : node.folder.name;
        out.push({ id: node.folder.id, label });
        walk(node.children, label);
      }
    };
    walk(folderTree, '');
    return out;
  }, [folderTree]);

  const folderById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of activeDocs) {
      for (const tag of doc.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [activeDocs]);

  const filters: JournalSearchFilters = useMemo(() => {
    const scopeType: JournalSearchFilters['type'] =
      view === 'favorites'
        ? 'favorite'
        : view === 'daily'
          ? 'daily'
          : view === 'trash'
            ? 'trash'
            : typeFilter;
    return {
      query,
      tag: tagFilter,
      folderId: folderFilter || null,
      includeSubfolders: true,
      type: scopeType
    };
  }, [query, view, typeFilter, tagFilter, folderFilter]);

  const isFiltering =
    query.trim().length > 0 || view !== 'all' || tagFilter !== null || folderFilter !== '' || typeFilter !== 'all';

  const results = useMemo(() => {
    let list = searchJournalDocuments(docs, folders, filters);
    if (view === 'recent') {
      list = [...list].sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt)).slice(0, 40);
    }
    // When filtering, exclude trashed docs from a results list that isn't Trash.
    if (view === 'trash' && tagFilter) {
      list = list.filter((item) => item.doc.tags.includes(tagFilter));
    }
    return list;
  }, [docs, folders, filters, view, tagFilter]);

  const visibleResults = results.slice(0, 120);

  useEffect(() => {
    setActiveResultIndex(0);
  }, [query, view, tagFilter, folderFilter, typeFilter]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const active = container.querySelector(`[data-search-index="${activeResultIndex}"]`) as HTMLElement | null;
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeResultIndex]);

  const rootDocs = useMemo(() => sortDocs(activeDocs.filter((doc) => !doc.folderId || !folderById.has(doc.folderId))), [activeDocs, folderById]);

  const docsByFolder = useMemo(() => {
    const map = new Map<string, JournalDocument[]>();
    for (const doc of activeDocs) {
      if (!doc.folderId || !folderById.has(doc.folderId)) continue;
      map.set(doc.folderId, [...(map.get(doc.folderId) || []), doc]);
    }
    for (const [key, list] of map) map.set(key, sortDocs(list));
    return map;
  }, [activeDocs, folderById]);

  const folderCount = useCallback(
    (folderId: string) => {
      const subtree = folderSubtreeIds(folders, folderId);
      return activeDocs.filter((doc) => doc.folderId && subtree.has(doc.folderId)).length;
    },
    [activeDocs, folders]
  );

  const moveTargets = useMemo(
    () => allFoldersFlat.map((folder) => ({ id: folder.id, label: folder.label })),
    [allFoldersFlat]
  );

  const docMenuItems = useCallback(
    (doc: JournalDocument): ContextMenuItem[] => {
      const items: ContextMenuItem[] = [];
      if (!doc.deletedAt) {
        items.push(
          { kind: 'item', id: 'open', label: t('Open', 'فتح'), icon: 'notebook', onSelect: () => onOpenDoc(doc.id) },
          {
            kind: 'item',
            id: 'open-split',
            label: t('Open to the side', 'فتح بجانب'),
            icon: 'split',
            onSelect: () => onOpenDocSplit(doc.id)
          },
          { kind: 'separator', id: 'sep1' },
          { kind: 'item', id: 'rename', label: t('Rename…', 'إعادة تسمية…'), icon: 'edit', onSelect: () => onRenameDoc(doc) },
          {
            kind: 'checkbox',
            id: 'favorite',
            label: t('Favorite', 'مفضلة'),
            checked: doc.favorite,
            onSelect: () => onToggleFavorite(doc)
          },
          {
            kind: 'checkbox',
            id: 'pin',
            label: t('Pinned', 'مثبّت'),
            checked: doc.pinned,
            onSelect: () => onTogglePin(doc)
          },
          {
            kind: 'submenu',
            id: 'move',
            label: t('Move to…', 'نقل إلى…'),
            icon: 'folder',
            items: [
              {
                kind: 'radio',
                id: 'move-root',
                label: t('Root (no folder)', 'الجذر (بدون مجلد)'),
                checked: !doc.folderId,
                onSelect: () => onMoveDoc(doc.id, null)
              },
              ...moveTargets.map((target) => ({
                kind: 'radio' as const,
                id: `move-${target.id}`,
                label: target.label,
                checked: doc.folderId === target.id,
                onSelect: () => onMoveDoc(doc.id, target.id)
              }))
            ]
          },
          {
            kind: 'item',
            id: 'export',
            label: t('Export as file', 'تصدير كملف'),
            icon: 'download',
            onSelect: () => onExportDoc(doc)
          },
          { kind: 'separator', id: 'sep2' },
          {
            kind: 'item',
            id: 'trash',
            label: t('Move to trash', 'نقل إلى المهملات'),
            icon: 'trash',
            tone: 'danger',
            onSelect: () => onDeleteDoc(doc)
          }
        );
      } else {
        items.push(
          {
            kind: 'item',
            id: 'restore',
            label: t('Restore', 'استعادة'),
            icon: 'restore',
            onSelect: () => onRestoreDoc(doc)
          },
          {
            kind: 'item',
            id: 'purge',
            label: t('Delete forever', 'حذف نهائي'),
            icon: 'trash',
            tone: 'danger',
            onSelect: () => onPurgeDoc(doc)
          }
        );
      }
      return items;
    },
    [
      isAr,
      moveTargets,
      onDeleteDoc,
      onExportDoc,
      onMoveDoc,
      onOpenDoc,
      onOpenDocSplit,
      onPurgeDoc,
      onRenameDoc,
      onRestoreDoc,
      onToggleFavorite,
      onTogglePin
    ]
  );

  const folderMenuItems = useCallback(
    (folder: JournalFolder): ContextMenuItem[] => {
      const forbidden = folderSubtreeIds(folders, folder.id);
      const targets = moveTargets.filter((target) => !forbidden.has(target.id));
      const items: ContextMenuItem[] = [
        {
          kind: 'item',
          id: 'new-note',
          label: t('New note here', 'ملاحظة جديدة هنا'),
          icon: 'plus',
          onSelect: () => onCreateDoc(folder.id)
        },
        {
          kind: 'item',
          id: 'new-folder',
          label: t('New subfolder', 'مجلد فرعي جديد'),
          icon: 'folder',
          onSelect: () => onCreateFolder(folder.id)
        },
        { kind: 'separator', id: 'sep1' },
        { kind: 'item', id: 'rename', label: t('Rename…', 'إعادة تسمية…'), icon: 'edit', onSelect: () => onRenameFolder(folder) },
        {
          kind: 'submenu',
          id: 'move',
          label: t('Move to…', 'نقل إلى…'),
          icon: 'folder',
          items: [
            {
              kind: 'radio',
              id: 'move-root',
              label: t('Root', 'الجذر'),
              checked: !folder.parentId,
              onSelect: () => onMoveFolder(folder.id, null)
            },
            ...targets.map((target) => ({
              kind: 'radio' as const,
              id: `move-${target.id}`,
              label: target.label,
              checked: folder.parentId === target.id,
              onSelect: () => onMoveFolder(folder.id, target.id)
            }))
          ]
        },
        { kind: 'separator', id: 'sep2' },
        {
          kind: 'item',
          id: 'delete',
          label: t('Delete folder', 'حذف المجلد'),
          icon: 'trash',
          tone: 'danger',
          onSelect: () => onDeleteFolder(folder)
        }
      ];
      return items;
    },
    [folders, isAr, moveTargets, onCreateDoc, onCreateFolder, onDeleteFolder, onMoveFolder, onRenameFolder]
  );

  /* ------------------------------------------------------------- drag & drop */
  const handleDocDragStart = (event: React.DragEvent, doc: JournalDocument) => {
    event.dataTransfer.setData(INTERNAL_DOC_DRAG_MIME, doc.id);
    event.dataTransfer.effectAllowed = 'move';
    setDragDocId(doc.id);
  };

  const handleDragEnd = () => {
    setDragDocId(null);
    setDropTarget(null);
  };

  const handleFolderDragOver = (event: React.DragEvent, folderId: string) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (!types.includes(INTERNAL_DOC_DRAG_MIME) && !types.includes(FOLDER_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget(`folder:${folderId}`);
  };

  const handleFolderDrop = (event: React.DragEvent, folderId: string) => {
    const docId = event.dataTransfer.getData(INTERNAL_DOC_DRAG_MIME);
    const draggedFolder = event.dataTransfer.getData(FOLDER_DRAG_MIME);
    if (docId) {
      event.preventDefault();
      event.stopPropagation();
      onMoveDoc(docId, folderId);
    } else if (draggedFolder) {
      event.preventDefault();
      event.stopPropagation();
      onMoveFolder(draggedFolder, folderId);
    }
    setDropTarget(null);
  };

  const handleDocDragOver = (event: React.DragEvent, targetId: string) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (!types.includes(INTERNAL_DOC_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget(`doc:${targetId}`);
  };

  const handleDocDrop = (event: React.DragEvent, targetId: string) => {
    const dragId = event.dataTransfer.getData(INTERNAL_DOC_DRAG_MIME);
    if (!dragId) return;
    event.preventDefault();
    event.stopPropagation();
    if (dragId === targetId) {
      setDropTarget(null);
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const position = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
    onDropDocOnDoc(dragId, targetId, position);
    setDropTarget(null);
  };

  /* --------------------------------------------------------------- rendering */
  const renderDocRow = (doc: JournalDocument, depth: number, flat = false) => {
    const isActive = doc.id === activeDocId;
    const dirty = dirtyDocIds.has(doc.id);
    const row = (
      <div
        key={doc.id}
        className={`jv-tree-row jv-doc-row ${isActive ? 'is-active' : ''} ${doc.deletedAt ? 'is-trashed' : ''} ${
          dropTarget === `doc:${doc.id}` ? 'is-drop-target' : ''
        } ${dragDocId === doc.id ? 'is-dragging' : ''}`}
        style={!flat && depth > 0 ? { paddingInlineStart: depth * 12 } : undefined}
        draggable={!doc.deletedAt}
        onDragStart={(event) => handleDocDragStart(event, doc)}
        onDragEnd={handleDragEnd}
        onDragOver={(event) => handleDocDragOver(event, doc.id)}
        onDrop={(event) => handleDocDrop(event, doc.id)}
      >
        <button
          type="button"
          className={`jv-nav-item ${isActive ? 'is-active' : ''}`}
          data-jv-navrow="true"
          onClick={() => (doc.deletedAt ? undefined : onOpenDoc(doc.id))}
          disabled={Boolean(doc.deletedAt)}
          aria-current={isActive ? 'page' : undefined}
          title={doc.title}
        >
          <span className="jv-row-icon">
            <NuqtaIcon name={docIconName(doc)} className="w-3.5 h-3.5" />
          </span>
          <span className="jv-row-label">{doc.title || t('Untitled', 'بدون عنوان')}</span>
          {dirty && <span className="jv-tab-dot" aria-label={t('Unsaved changes', 'تغييرات غير محفوظة')} />}
          {doc.pinned && (
            <span className="jv-doc-meta" title={t('Pinned', 'مثبّت')}>
              <NuqtaIcon name="pin" className="w-3 h-3" />
            </span>
          )}
          {doc.favorite && (
            <span className="jv-doc-meta" title={t('Favorite', 'مفضلة')}>
              <NuqtaIcon name="star" className="w-3 h-3" />
            </span>
          )}
          {doc.externalFileMetadata && (
            <span className="jv-doc-meta" title={t('External file', 'ملف خارجي')}>
              <NuqtaIcon name="upload" className="w-3 h-3" />
            </span>
          )}
        </button>
        {!doc.deletedAt && (
          <span className="jv-row-actions">
            <button
              type="button"
              className="jv-btn jv-btn--icon"
              aria-label={t(`Rename ${doc.title}`, `إعادة تسمية ${doc.title}`)}
              title={t('Rename', 'إعادة تسمية')}
              onClick={(event) => {
                event.stopPropagation();
                onRenameDoc(doc);
              }}
            >
              <NuqtaIcon name="edit" className="w-3 h-3" />
            </button>
            <button
              type="button"
              className="jv-btn jv-btn--icon jv-btn--danger"
              aria-label={t(`Move ${doc.title} to trash`, `نقل ${doc.title} إلى المهملات`)}
              title={t('Move to trash', 'نقل إلى المهملات')}
              onClick={(event) => {
                event.stopPropagation();
                onDeleteDoc(doc);
              }}
            >
              <NuqtaIcon name="trash" className="w-3 h-3" />
            </button>
          </span>
        )}
      </div>
    );
    return (
      <ContextMenu key={doc.id} items={docMenuItems(doc)} ariaLabel={t(`Actions for ${doc.title}`, `إجراءات ${doc.title}`)}>
        {row}
      </ContextMenu>
    );
  };

  const renderFolderNode = (node: JournalFolderNode, depth: number): React.ReactNode => {
    const { folder, children } = node;
    const expanded = expandedSet.has(folder.id);
    const docsHere = docsByFolder.get(folder.id) || [];
    const selected = selectedFolderId === folder.id;
    const row = (
      <div
        key={folder.id}
        className={`jv-tree-row jv-folder-row ${dropTarget === `folder:${folder.id}` ? 'is-drop-target' : ''}`}
        style={depth > 0 ? { paddingInlineStart: depth * 12 } : undefined}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(FOLDER_DRAG_MIME, folder.id);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={handleDragEnd}
        onDragOver={(event) => handleFolderDragOver(event, folder.id)}
        onDrop={(event) => handleFolderDrop(event, folder.id)}
      >
        <button
          type="button"
          className="jv-tree-toggle"
          aria-expanded={expanded}
          aria-label={expanded ? t(`Collapse ${folder.name}`, `طيّ ${folder.name}`) : t(`Expand ${folder.name}`, `توسيع ${folder.name}`)}
          onClick={() => toggleFolder(folder.id)}
        >
          <NuqtaIcon name="chevronRight" className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          className={`jv-nav-item ${selected ? 'is-active' : ''}`}
          data-jv-navrow="true"
          onClick={() => {
            setSelectedFolderId(folder.id);
            if (!expanded) toggleFolder(folder.id);
          }}
          onDoubleClick={() => onRenameFolder(folder)}
          title={folder.name}
          aria-pressed={selected}
        >
          <span className="jv-row-icon">
            <NuqtaIcon name="folder" className="w-3.5 h-3.5" />
          </span>
          <span className="jv-row-label">{folder.name}</span>
          <span className="jv-nav-count">{folderCount(folder.id) || undefined}</span>
        </button>
        <span className="jv-row-actions">
          <button
            type="button"
            className="jv-btn jv-btn--icon"
            aria-label={t(`New note in ${folder.name}`, `ملاحظة جديدة في ${folder.name}`)}
            title={t('New note in folder', 'ملاحظة جديدة في المجلد')}
            onClick={(event) => {
              event.stopPropagation();
              onCreateDoc(folder.id);
            }}
          >
            <NuqtaIcon name="plus" className="w-3 h-3" />
          </button>
        </span>
      </div>
    );
    return (
      <React.Fragment key={folder.id}>
        <ContextMenu items={folderMenuItems(folder)} ariaLabel={t(`Actions for folder ${folder.name}`, `إجراءات المجلد ${folder.name}`)}>
          {row}
        </ContextMenu>
        {expanded && (
          <>
            {children.map((child) => renderFolderNode(child, depth + 1))}
            {docsHere.map((doc) => renderDocRow(doc, depth + 1))}
            {children.length === 0 && docsHere.length === 0 && (
              <div className="jv-explorer-empty" style={{ padding: '4px 10px 8px', textAlign: 'start' }}>
                {t('Empty folder', 'مجلد فارغ')}
              </div>
            )}
          </>
        )}
      </React.Fragment>
    );
  };

  const navItems: Array<{ id: JournalExplorerView; label: string; icon: IconName; count?: number }> = [
    { id: 'all', label: t('All notes', 'كل الملاحظات'), icon: 'notebook', count: activeDocs.length },
    {
      id: 'favorites',
      label: t('Favorites', 'المفضلة'),
      icon: 'star',
      count: activeDocs.filter((doc) => doc.favorite).length
    },
    {
      id: 'daily',
      label: t('Daily notes', 'اليوميات'),
      icon: 'calendar',
      count: activeDocs.filter((doc) => doc.dailyDate).length
    },
    { id: 'recent', label: t('Recent', 'الأحدث'), icon: 'clock' },
    ...(trashDocs.length > 0
      ? [{ id: 'trash' as const, label: t('Trash', 'المهملات'), icon: 'trash' as const, count: trashDocs.length }]
      : [])
  ];

  const selectView = (next: JournalExplorerView) => {
    setView(next);
    setTagFilter(null);
    setFolderFilter('');
    setTypeFilter('all');
    setQuery('');
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveResultIndex((prev) => Math.min(visibleResults.length - 1, prev + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveResultIndex((prev) => Math.max(0, prev - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = visibleResults[activeResultIndex];
      if (item && !item.doc.deletedAt) onOpenDoc(item.doc.id);
    } else if (event.key === 'Escape') {
      if (query) {
        event.preventDefault();
        setQuery('');
      }
    }
  };

  const handleTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.closest('[data-jv-navrow]')) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const container = scrollRef.current;
    if (!container) return;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-jv-navrow]')).filter(
      (el) => !el.hasAttribute('disabled')
    );
    const index = rows.indexOf(target.closest('[data-jv-navrow]') as HTMLElement);
    if (index === -1) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowDown') next = Math.min(rows.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = rows.length - 1;
    rows[next]?.focus();
    rows[next]?.scrollIntoView({ block: 'nearest' });
  };

  const handleImportButton = () => onOpenImport();

  return (
    <aside
      className={`jv-explorer ${mobileOpen ? 'is-mobile-open' : ''}`}
      dir={isAr ? 'rtl' : 'ltr'}
      aria-label={t('Document explorer', 'مستكشف المستندات')}
    >
      <div className="jv-explorer-head">
        <div className="jv-search">
          <NuqtaIcon name="search" className="w-3.5 h-3.5" />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('Search notes, tags, aliases…', 'ابحث في الملاحظات والوسوم…')}
            aria-label={t('Search documents', 'البحث في المستندات')}
            type="search"
          />
          {query && (
            <button
              type="button"
              className="jv-btn jv-btn--icon jv-btn--sm"
              onClick={() => {
                setQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label={t('Clear search', 'مسح البحث')}
            >
              <NuqtaIcon name="close" className="w-3 h-3" />
            </button>
          )}
        </div>
        <div className="jv-explorer-actions">
          <button
            type="button"
            className="jv-btn jv-btn--ghost"
            onClick={() => onCreateDoc(selectedFolderId)}
            title={t('New note', 'ملاحظة جديدة')}
          >
            <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
            {t('Note', 'ملاحظة')}
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--ghost"
            onClick={() => onCreateFolder(selectedFolderId)}
            title={t('New folder', 'مجلد جديد')}
          >
            <NuqtaIcon name="folder" className="w-3.5 h-3.5" />
            {t('Folder', 'مجلد')}
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--ghost"
            onClick={handleImportButton}
            title={t('Import Markdown or text files', 'استيراد ملفات Markdown أو نص')}
          >
            <NuqtaIcon name="upload" className="w-3.5 h-3.5" />
            {t('Import', 'استيراد')}
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--ghost"
            onClick={() => onOpenDaily(todayKey)}
            title={t("Today's daily note", 'ملاحظة اليوم')}
          >
            <NuqtaIcon name="calendar" className="w-3.5 h-3.5" />
            {t('Today', 'اليوم')}
          </button>
        </div>
        <div className="jv-filter-row">
          <NuqtaSelect
            value={folderFilter}
            onChange={(event) => setFolderFilter(event.target.value)}
            ariaLabel={t('Filter by folder', 'تصفية حسب المجلد')}
            size="sm"
            className="jv-filter-select"
            options={[
              { value: '', label: t('All folders', 'كل المجلدات') },
              ...allFoldersFlat.map((folder) => ({ value: folder.id, label: folder.label }))
            ]}
          />
          <NuqtaSelect
            value={view === 'all' ? typeFilter : 'all'}
            onChange={(event) =>
              setTypeFilter(event.target.value as 'all' | 'markdown' | 'text' | 'daily' | 'external')
            }
            disabled={view !== 'all'}
            ariaLabel={t('Filter by type', 'تصفية حسب النوع')}
            size="sm"
            className="jv-filter-select"
            options={[
              { value: 'all', label: t('All types', 'كل الأنواع') },
              { value: 'markdown', label: 'Markdown' },
              { value: 'text', label: t('Plain text', 'نص عادي') },
              { value: 'daily', label: t('Daily note', 'يومية') },
              { value: 'external', label: t('External file', 'ملف خارجي') }
            ]}
          />
          {(tagFilter || folderFilter || typeFilter !== 'all' || query) && (
            <button
              type="button"
              className="jv-chip jv-chip--button"
              onClick={() => {
                setTagFilter(null);
                setFolderFilter('');
                setTypeFilter('all');
                setQuery('');
              }}
            >
              {t('Clear', 'مسح')}
              <NuqtaIcon name="close" className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div
        className="jv-explorer-scroll"
        ref={scrollRef}
        onKeyDown={handleTreeKeyDown}
        onDragOver={(event) => {
          // Allow dropping docs on the root area to unfile them.
          if (Array.from(event.dataTransfer.types || []).includes(INTERNAL_DOC_DRAG_MIME)) {
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          const docId = event.dataTransfer.getData(INTERNAL_DOC_DRAG_MIME);
          if (docId) {
            event.preventDefault();
            onMoveDoc(docId, null);
          }
        }}
      >
        <div className="jv-nav-list" role="navigation" aria-label={t('Library views', 'عروض المكتبة')}>
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`jv-nav-item ${view === item.id ? 'is-active' : ''}`}
              data-jv-navrow="true"
              aria-current={view === item.id ? 'true' : undefined}
              onClick={() => selectView(item.id)}
            >
              <span className="jv-row-icon">
                <NuqtaIcon name={item.icon} className="w-3.5 h-3.5" />
              </span>
              <span className="jv-row-label">{item.label}</span>
              {typeof item.count === 'number' && <span className="jv-nav-count">{item.count}</span>}
            </button>
          ))}
        </div>

        {tagCounts.length > 0 && (
          <>
            <div className="jv-section-label">
              <span>{t('Tags', 'الوسوم')}</span>
            </div>
            <div className="jv-tag-cloud">
              {tagCounts.slice(0, 24).map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  className={`jv-chip jv-chip--button ${tagFilter === tag ? 'jv-chip--active' : ''}`}
                  aria-pressed={tagFilter === tag}
                  onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
                  title={t(`${count} notes tagged #${tag}`, `${count} ملاحظة موسومة #${tag}`)}
                >
                  #{tag}
                  <span className="jv-nav-count">{count}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {isFiltering ? (
          <>
            <div className="jv-section-label">
              <span>
                {view === 'trash'
                  ? t('Trash', 'المهملات')
                  : query.trim()
                    ? t('Search results', 'نتائج البحث')
                    : t('Notes', 'الملاحظات')}
              </span>
              <span>{results.length}</span>
            </div>
            {view === 'trash' && trashDocs.length > 0 && (
              <div style={{ padding: '0 6px 6px' }}>
                <button type="button" className="jv-btn jv-btn--sm jv-btn--danger" onClick={onEmptyTrash}>
                  <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                  {t('Empty trash', 'إفراغ المهملات')}
                </button>
              </div>
            )}
            {visibleResults.length === 0 ? (
              <div className="jv-explorer-empty">
                {t('No notes match these filters.', 'لا توجد ملاحظات تطابق هذه المرشحات.')}
              </div>
            ) : (
              visibleResults.map((result, index) => {
                const doc = result.doc;
                const snippet = result.matches.find((match) => match.field === 'body')?.snippet ||
                  result.matches.find((match) => match.field !== 'title')?.snippet ||
                  '';
                const matchField = result.matches.find((match) => match.field !== 'body' && match.field !== 'title')?.field;
                return (
                  <ContextMenu key={doc.id} items={docMenuItems(doc)} ariaLabel={t(`Actions for ${doc.title}`, `إجراءات ${doc.title}`)}>
                    <button
                      type="button"
                      className={`jv-search-result ${index === activeResultIndex ? 'is-active' : ''}`}
                      data-search-index={index}
                      data-jv-navrow="true"
                      onClick={() => (doc.deletedAt ? undefined : onOpenDoc(doc.id))}
                      onMouseEnter={() => setActiveResultIndex(index)}
                      disabled={Boolean(doc.deletedAt)}
                    >
                      <span className="jv-search-result-title">
                        {highlightSnippet(doc.title || t('Untitled', 'بدون عنوان'), query)}
                        {doc.deletedAt && ` · ${t('Trashed', 'في المهملات')}`}
                      </span>
                      {snippet && (
                        <span className="jv-search-result-snippet">{highlightSnippet(snippet, query)}</span>
                      )}
                      <span className="jv-doc-meta" style={{ gap: 4 }}>
                        {doc.dailyDate && <span className="jv-chip">{doc.dailyDate}</span>}
                        {matchField === 'tag' && <span className="jv-chip">{t('tag match', 'تطابق وسم')}</span>}
                        {matchField === 'alias' && <span className="jv-chip">{t('alias match', 'تطابق اسم مستعار')}</span>}
                        {matchField === 'frontmatter' && <span className="jv-chip">{t('property match', 'تطابق خاصية')}</span>}
                        {doc.folderId && folderById.get(doc.folderId) && (
                          <span className="jv-chip">{folderPath(folders, doc.folderId)}</span>
                        )}
                      </span>
                    </button>
                  </ContextMenu>
                );
              })
            )}
            {results.length > visibleResults.length && (
              <div className="jv-explorer-empty">
                {t(`Showing first ${visibleResults.length} of ${results.length}. Refine the search to narrow down.`, `عرض أول ${visibleResults.length} من ${results.length}. حسّن البحث لتضييق النتائج.`)}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="jv-section-label">
              <span>{t('Folders', 'المجلدات')}</span>
              <button
                type="button"
                className="jv-btn jv-btn--icon jv-btn--sm"
                onClick={() => onCreateFolder(null)}
                aria-label={t('New folder', 'مجلد جديد')}
                title={t('New folder', 'مجلد جديد')}
              >
                <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
              </button>
            </div>
            {folderTree.length === 0 ? (
              <div className="jv-explorer-empty" style={{ padding: '6px 10px 10px', textAlign: 'start' }}>
                {t('No folders yet. Create one to organise notes.', 'لا توجد مجلدات بعد. أنشئ مجلداً لتنظيم الملاحظات.')}
              </div>
            ) : (
              folderTree.map((node) => renderFolderNode(node, 0))
            )}

            <div className="jv-section-label">
              <span>{t('Unfiled notes', 'ملاحظات بدون مجلد')}</span>
              <span>{rootDocs.length}</span>
            </div>
            {rootDocs.length === 0 ? (
              <div className="jv-explorer-empty">
                {activeDocs.length === 0
                  ? t('No notes yet. Create a note or import Markdown files.', 'لا توجد ملاحظات بعد. أنشئ ملاحظة أو استورد ملفات Markdown.')
                  : t('All notes are inside folders.', 'كل الملاحظات داخل مجلدات.')}
              </div>
            ) : (
              rootDocs.map((doc) => renderDocRow(doc, 0, true))
            )}
          </>
        )}
      </div>

      <div className="jv-explorer-foot">
        <span>
          {isAr
            ? `${activeDocs.length} ${activeDocs.length === 1 ? 'ملاحظة' : 'ملاحظات'} · ${folders.length} ${folders.length === 1 ? 'مجلد' : 'مجلدات'}`
            : `${activeDocs.length} ${activeDocs.length === 1 ? 'note' : 'notes'} · ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`}
        </span>
        <span style={{ display: 'inline-flex', gap: 2 }}>
          <button
            type="button"
            className="jv-btn jv-btn--icon jv-btn--sm"
            onClick={onOpenAttachments}
            aria-label={t('Attachments', 'المرفقات')}
            title={t('Manage attachments', 'إدارة المرفقات')}
          >
            <NuqtaIcon name="image" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--icon jv-btn--sm"
            onClick={onOpenExternalFile}
            aria-label={t('Open external file', 'فتح ملف خارجي')}
            title={t('Open an external Markdown file', 'فتح ملف Markdown خارجي')}
          >
            <NuqtaIcon name="upload" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--icon jv-btn--sm"
            onClick={onOpenExternalVault}
            aria-label={t('Open local folder as vault', 'فتح مجلد محلي كمكتبة')}
            title={t('Open a local folder as an external vault', 'فتح مجلد محلي كمكتبة خارجية')}
          >
            <NuqtaIcon name="folder" className="w-3.5 h-3.5" />
          </button>
        </span>
      </div>
    </aside>
  );
};
