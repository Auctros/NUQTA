import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  JournalAssetRecord,
  JournalDocument,
  JournalTextDirection
} from '../../types';
import { NuqtaIcon } from '../NuqtaIcon';
import { feedback } from '../ui';
import type { IconName } from '../NuqtaIcon';
import { JournalPreview } from './JournalPreview';
import { JournalWysiwyg, type JournalWysiwygHandle } from './JournalWysiwyg';
import {
  completeWikiLink,
  countWords,
  findTextMatches,
  insertBlock,
  prefixSelectedLines,
  replaceAllText,
  replaceTextRange,
  resolveDocDirection,
  toggleWrapSelection,
  wikiTypeaheadContext,
  wrapSelection,
  type TextEditResult,
  type WikiTypeaheadContext
} from '../../lib/journal/editorAssist';
import {
  highlightMarkdownSource,
  parseFrontmatter,
  replaceMarkdownBody,
  toggleTaskAtIndex,
  type JournalOutlineItem
} from '../../lib/journal/markdown';
import {
  normalizeDocName,
  type JournalResolver,
  type WikiResolution
} from '../../lib/journal/model';
import type { JournalMode, JournalDirectionPref, JournalWritingToolsMode } from '../../lib/journal/prefs';

export type PaneSaveState = 'idle' | 'saved' | 'saving' | 'dirty' | 'error';

export interface JournalEditorPaneProps {
  doc: JournalDocument;
  content: string;
  docs: JournalDocument[];
  isAr: boolean;
  isPrimary: boolean;
  isSplit: boolean;
  mode: JournalMode;
  lineWrap: boolean;
  directionPref: JournalDirectionPref;
  writingTools: JournalWritingToolsMode;
  dirty: boolean;
  saveState: PaneSaveState;
  saveError?: string;
  resolver: JournalResolver;
  onContentChange: (docId: string, content: string) => void;
  onTitleCommit: (docId: string, title: string) => void;
  onSaveNow: (docId: string) => void;
  onUpdateMeta: (
    docId: string,
    patch: Partial<Pick<JournalDocument, 'favorite' | 'pinned' | 'direction'>>
  ) => void;
  onOpenDoc: (id: string) => void;
  onOpenSplit: (id: string) => void;
  onCloseSplit: () => void;
  onWikiLinkClick: (target: string, resolution: WikiResolution) => void;
  onCreateLinkedNote: (title: string) => string;
  onOpenAsset: (assetId: string) => void;
  onCreateAsset: (file: File) => Promise<{ asset?: JournalAssetRecord; error?: string }>;
  onDailyNavigate: (dateKey: string) => void;
  onSaveExternal: (docId: string) => void;
  onActiveHeading: (index: number) => void;
  onOutlineChange: (items: JournalOutlineItem[]) => void;
  jumpRequest: { index: number; line: number; nonce: number } | null;
  onAttachmentDropHandled: () => void;
}

interface TypeaheadState {
  context: WikiTypeaheadContext;
  index: number;
}

const IMPORT_EXT_RE = /\.(md|markdown|txt)$/i;

export const JournalEditorPane: React.FC<JournalEditorPaneProps> = ({
  doc,
  content,
  docs,
  isAr,
  isPrimary,
  isSplit,
  mode,
  lineWrap,
  directionPref,
  writingTools,
  dirty,
  saveState,
  saveError,
  resolver,
  onContentChange,
  onTitleCommit,
  onSaveNow,
  onUpdateMeta,
  onOpenDoc,
  onOpenSplit,
  onCloseSplit,
  onWikiLinkClick,
  onCreateLinkedNote,
  onOpenAsset,
  onCreateAsset,
  onDailyNavigate,
  onSaveExternal,
  onActiveHeading,
  onOutlineChange,
  jumpRequest,
  onAttachmentDropHandled
}) => {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  const pendingSelection = useRef<[number, number] | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const paneRef = useRef<HTMLElement | null>(null);
  const [titleDraft, setTitleDraft] = useState(doc.title);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);
  const [typeahead, setTypeahead] = useState<TypeaheadState | null>(null);

  useEffect(() => {
    setTitleDraft(doc.title);
  }, [doc.id, doc.title]);

  useEffect(() => {
    setTypeahead(null);
  }, [doc.id]);

  // Restore the selection after a programmatic edit re-renders the textarea.
  useEffect(() => {
    if (!pendingSelection.current) return;
    const ta = textareaRef.current;
    if (!ta) return;
    const [start, end] = pendingSelection.current;
    pendingSelection.current = null;
    ta.focus();
    try {
      ta.setSelectionRange(start, end);
    } catch {
      /* ignore */
    }
  }, [content]);

  const applyEdit = useCallback(
    (result: TextEditResult) => {
      contentRef.current = result.text;
      pendingSelection.current = [result.selectionStart, result.selectionEnd];
      onContentChange(doc.id, result.text);
    },
    [doc.id, onContentChange]
  );

  const readSelection = useCallback((): { start: number; end: number } => {
    const ta = textareaRef.current;
    if (!ta) return { start: contentRef.current.length, end: contentRef.current.length };
    return { start: ta.selectionStart ?? 0, end: ta.selectionEnd ?? 0 };
  }, []);

  const setContentFromPreview = useCallback(
    (next: string) => {
      contentRef.current = next;
      onContentChange(doc.id, next);
    },
    [doc.id, onContentChange]
  );

  const headingSample = `${doc.title}\n${parseFrontmatter(content).body.slice(0, 600)}`;
  const wysiwygRef = useRef<JournalWysiwygHandle | null>(null);
  const dir = resolveDocDirection(doc.direction, directionPref, headingSample);
  const handleWysiwygBody = useCallback(
    (body: string) => {
      onContentChange(doc.id, replaceMarkdownBody(contentRef.current, body));
    },
    [doc.id, onContentChange]
  );


  const words = useMemo(() => countWords(content), [content]);

  /* ------------------------------------------------------------ find/replace */
  const matches = useMemo(
    () => findTextMatches(content, findQuery, caseSensitive),
    [content, findQuery, caseSensitive]
  );

  useEffect(() => {
    setMatchIndex(0);
  }, [findQuery, caseSensitive]);

  const focusMatch = useCallback(
    (index: number) => {
      const ta = textareaRef.current;
      const list = findTextMatches(contentRef.current, findQuery, caseSensitive);
      if (!ta || list.length === 0) return;
      const safe = ((index % list.length) + list.length) % list.length;
      ta.focus();
      ta.setSelectionRange(list[safe].start, list[safe].end);
      setMatchIndex(safe);
    },
    [caseSensitive, findQuery]
  );

  const handleFindNext = (delta = 1) => {
    if (matches.length === 0) return;
    focusMatch(matchIndex + delta);
  };

  const handleReplaceCurrent = () => {
    const list = findTextMatches(contentRef.current, findQuery, caseSensitive);
    if (list.length === 0) return;
    const idx = Math.min(Math.max(0, matchIndex), list.length - 1);
    const result = replaceTextRange(contentRef.current, list[idx], replaceQuery);
    applyEdit(result);
    setMatchIndex(Math.min(idx, Math.max(0, list.length - 1)));
  };

  const handleReplaceAll = () => {
    const result = replaceAllText(contentRef.current, findQuery, replaceQuery, caseSensitive);
    if (result.count === 0) return;
    const end = result.text.length;
    applyEdit({ text: result.text, selectionStart: end, selectionEnd: end });
    feedback.success(t(`${result.count} replaced`, `تم استبدال ${result.count}`));
  };

  /* -------------------------------------------------------------- formatting */
  const format = useCallback(
    (kind: string) => {
      if (mode === 'reading') return;
      const { start, end } = readSelection();
      const text = contentRef.current;
      if (kind === 'bold') applyEdit(toggleWrapSelection(text, start, end, '**', '**', t('bold', 'عريض')));
      else if (kind === 'italic') applyEdit(toggleWrapSelection(text, start, end, '*', '*', t('italic', 'مائل')));
      else if (kind === 'strike') applyEdit(toggleWrapSelection(text, start, end, '~~', '~~', t('text', 'نص')));
      else if (kind === 'code') {
        const selected = text.slice(start, end);
        if (selected.includes('\n')) applyEdit(insertBlock(text, start, end, `\`\`\`\n${selected}\n\`\`\``));
        else applyEdit(toggleWrapSelection(text, start, end, '`', '`', 'code'));
      } else if (kind === 'h1') applyEdit(prefixSelectedLines(text, start, end, '# '));
      else if (kind === 'h2') applyEdit(prefixSelectedLines(text, start, end, '## '));
      else if (kind === 'h3') applyEdit(prefixSelectedLines(text, start, end, '### '));
      else if (kind === 'quote') applyEdit(prefixSelectedLines(text, start, end, '> '));
      else if (kind === 'ul') applyEdit(prefixSelectedLines(text, start, end, '- '));
      else if (kind === 'ol') applyEdit(prefixSelectedLines(text, start, end, '1. '));
      else if (kind === 'task') applyEdit(prefixSelectedLines(text, start, end, '- [ ] '));
      else if (kind === 'hr') applyEdit(insertBlock(text, start, end, '---'));
      else if (kind === 'table')
        applyEdit(insertBlock(text, start, end, '| Column | Column |\n| --- | --- |\n|  |  |'));
      else if (kind === 'codeblock')
        applyEdit(insertBlock(text, start, end, '```\n\n```'));
      else if (kind === 'link') {
        const selected = text.slice(start, end);
        const label = selected || t('link text', 'نص الرابط');
        const result = wrapSelection(text, start, end, '[', `](https://)`, label);
        // Select the placeholder URL so typing replaces it.
        const urlStart = result.selectionEnd + 2;
        applyEdit({ text: result.text, selectionStart: urlStart, selectionEnd: urlStart + 8 });
      } else if (kind === 'wikilink') {
        const selected = text.slice(start, end);
        const result = wrapSelection(text, start, end, '[[', ']]', selected || '');
        applyEdit(result);
      } else if (kind === 'callout') {
        applyEdit(insertBlock(text, start, end, '> [!NOTE]\n> '));
      }
    },
    [applyEdit, mode, readSelection, isAr] // eslint-disable-line react-hooks/exhaustive-deps
  );

  /* -------------------------------------------------------------- attachments */
  const insertSnippet = useCallback(
    (snippet: string, asBlock = false) => {
      const { start, end } = readSelection();
      const text = contentRef.current;
      if (asBlock) applyEdit(insertBlock(text, start, end, snippet));
      else {
        const next = `${text.slice(0, start)}${snippet}${text.slice(end)}`;
        const cursor = start + snippet.length;
        applyEdit({ text: next, selectionStart: cursor, selectionEnd: cursor });
      }
    },
    [applyEdit, readSelection]
  );

  const attachFiles = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        const result = await onCreateAsset(file);
        if (!result.asset) {
          const reason = result.error === 'too_large'
            ? t('File is larger than the 12 MB attachment limit.', 'الملف أكبر من حد المرفقات 12 ميجابايت.')
            : result.error === 'unsupported_type'
              ? t('This attachment type is not supported.', 'نوع المرفق غير مدعوم.')
              : t('Could not read the attachment.', 'تعذّرت قراءة المرفق.');
          feedback.error(`${file.name}: ${reason}`);
          continue;
        }
        const asset = result.asset;
        const isImage = asset.kind === 'image';
        const label = asset.name.replace(/[[\]]/g, '');
        const snippet = isImage
          ? `![${label}](nuqta-asset://${asset.id})`
          : `[${label}](nuqta-asset://${asset.id})`;
        insertSnippet(snippet, isImage);
      }
    },
    [insertSnippet, onCreateAsset, isAr] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData?.files || []);
    if (files.length === 0) return;
    event.preventDefault();
    void attachFiles(files);
  };

  const handlePaneDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.types || !Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
  };

  const handlePaneDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length === 0) return;
    const importable = files.some((file) => IMPORT_EXT_RE.test(file.name));
    if (importable) {
      // Let the page-level drop handler import Markdown/TXT files as documents.
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onAttachmentDropHandled();
    void attachFiles(files);
  };

  /* --------------------------------------------------------------- typeahead */
  const suggestions = useMemo(() => {
    if (!typeahead) return [];
    const q = normalizeDocName(typeahead.context.query);
    const active = docs.filter((d) => !d.deletedAt && d.id !== doc.id);
    const scored = active
      .map((d) => {
        const titleKey = normalizeDocName(d.title);
        const aliasHit = d.aliases.some((a) => normalizeDocName(a).includes(q));
        if (!q) return { doc: d, rank: 2 };
        if (titleKey.startsWith(q)) return { doc: d, rank: 0 };
        if (titleKey.includes(q)) return { doc: d, rank: 1 };
        if (aliasHit) return { doc: d, rank: 2 };
        return null;
      })
      .filter((entry): entry is { doc: JournalDocument; rank: number } => entry !== null);
    scored.sort((a, b) => a.rank - b.rank || a.doc.title.localeCompare(b.doc.title));
    return scored.slice(0, 8).map((entry) => entry.doc);
  }, [docs, typeahead, doc.id]);

  const showCreateOption = Boolean(typeahead && typeahead.context.query.trim().length > 0);
  const typeaheadCount = suggestions.length + (showCreateOption ? 1 : 0);

  const refreshTypeahead = (value: string, cursor: number) => {
    const context = wikiTypeaheadContext(value, cursor);
    if (!context) {
      setTypeahead(null);
      return;
    }
    setTypeahead((prev) => ({
      context,
      index: prev && prev.context.replaceStart === context.replaceStart && prev.context.query === context.query ? Math.min(prev.index, 7) : 0
    }));
  };

  const chooseTypeahead = (optionIndex: number) => {
    if (!typeahead) return;
    const context = typeahead.context;
    if (optionIndex < suggestions.length) {
      applyEdit(completeWikiLink(contentRef.current, context, suggestions[optionIndex].title));
    } else if (showCreateOption) {
      const requested = context.query.trim();
      const finalTitle = onCreateLinkedNote(requested);
      applyEdit(completeWikiLink(contentRef.current, context, finalTitle));
    }
    setTypeahead(null);
  };

  const handleTextareaChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value;
    contentRef.current = value;
    onContentChange(doc.id, value);
    refreshTypeahead(value, event.target.selectionStart ?? value.length);
  };

  const handleTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (typeahead && typeaheadCount > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setTypeahead((prev) => (prev ? { ...prev, index: (prev.index + 1) % typeaheadCount } : prev));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setTypeahead((prev) => (prev ? { ...prev, index: (prev.index - 1 + typeaheadCount) % typeaheadCount } : prev));
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        chooseTypeahead(typeahead.index % typeaheadCount);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setTypeahead(null);
        return;
      }
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      onSaveNow(doc.id);
      return;
    }
    if (mod && !event.shiftKey && (event.key === 'b' || event.key === 'B')) {
      event.preventDefault();
      format('bold');
      return;
    }
    if (mod && !event.shiftKey && (event.key === 'i' || event.key === 'I')) {
      event.preventDefault();
      format('italic');
      return;
    }
    if (mod && !event.shiftKey && (event.key === 'k' || event.key === 'K')) {
      event.preventDefault();
      format('link');
      return;
    }
    if (mod && !event.shiftKey && (event.key === 'f' || event.key === 'F')) {
      event.preventDefault();
      setFindOpen(true);
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && !typeahead) {
      event.preventDefault();
      const { start, end } = readSelection();
      const next = `${contentRef.current.slice(0, start)}  ${contentRef.current.slice(end)}`;
      applyEdit({ text: next, selectionStart: start + 2, selectionEnd: start + 2 });
      return;
    }
    if (event.key === 'Escape' && findOpen) {
      setFindOpen(false);
      return;
    }
  };

  /* ------------------------------------------------------------ scroll spy */
  const activeHeadingRef = useRef(-1);
  const handlePreviewScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const headings = Array.from(container.querySelectorAll('.jv-preview h1, .jv-preview h2, .jv-preview h3, .jv-preview h4, .jv-preview h5, .jv-preview h6'));
    if (headings.length === 0) {
      if (activeHeadingRef.current !== -1) {
        activeHeadingRef.current = -1;
        onActiveHeading(-1);
      }
      return;
    }
    const top = container.getBoundingClientRect().top + 64;
    let current = 0;
    headings.forEach((heading, index) => {
      if (heading.getBoundingClientRect().top <= top) current = index;
    });
    if (current !== activeHeadingRef.current) {
      activeHeadingRef.current = current;
      onActiveHeading(current);
    }
  }, [onActiveHeading]);

  const handleSourceScroll = (event: React.UIEvent<HTMLTextAreaElement>) => {
    const pre = highlightRef.current;
    if (!pre) return;
    pre.scrollTop = event.currentTarget.scrollTop;
    pre.scrollLeft = event.currentTarget.scrollLeft;
  };

  const previewResolve = useCallback(
    (target: string) => resolver(target),
    [resolver]
  );

  const handleWikiClick = useCallback(
    (target: string, resolution: WikiResolution) => {
      onWikiLinkClick(target, resolution);
    },
    [onWikiLinkClick]
  );

  const handleToggleTask = useCallback(
    (index: number) => {
      const result = toggleTaskAtIndex(contentRef.current, index);
      if (result) setContentFromPreview(result.content);
    },
    [setContentFromPreview]
  );

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(doc.title);
      return;
    }
    if (trimmed !== doc.title) onTitleCommit(doc.id, trimmed);
  };

  /* ------------------------------------------------------------- outline jump */
  const lastJumpNonce = useRef(0);
  useEffect(() => {
    if (!jumpRequest || jumpRequest.nonce === lastJumpNonce.current) return;
    lastJumpNonce.current = jumpRequest.nonce;
    if (mode === 'reading') {
      const container = scrollRef.current;
      const headings = container?.querySelectorAll('.jv-preview h1, .jv-preview h2, .jv-preview h3, .jv-preview h4, .jv-preview h5, .jv-preview h6');
      const heading = headings?.[jumpRequest.index] as HTMLElement | undefined;
      if (heading) {
        heading.scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      }
    }
    if (mode === 'source') {
      const ta = textareaRef.current;
      if (!ta) return;
      const lines = contentRef.current.split('\n');
      const lineIndex = Math.min(Math.max(0, jumpRequest.line), Math.max(0, lines.length - 1));
      let offset = 0;
      for (let i = 0; i < lineIndex; i += 1) offset += (lines[i]?.length ?? 0) + 1;
      const lineLength = lines[lineIndex]?.length ?? 0;
      if (mode === 'source') {
        ta.focus();
        try {
          ta.setSelectionRange(offset, offset + lineLength);
        } catch {
          /* ignore */
        }
        const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 22;
        ta.scrollTop = Math.max(0, lineIndex * lineHeight - ta.clientHeight / 3);
        if (highlightRef.current) highlightRef.current.scrollTop = ta.scrollTop;
      }
    }
  }, [jumpRequest, mode]);

  const sourceEditor = (
    <div className={`jv-source-wrap ${lineWrap ? '' : 'is-nowrap'} ${mode === 'source' ? 'is-full' : ''}`}>
      <div className="jv-source-inner">
        <pre className="jv-source-highlight" aria-hidden="true" ref={highlightRef}>
          <code dangerouslySetInnerHTML={{ __html: `${highlightMarkdownSource(content)}\n` }} />
        </pre>
        <textarea
          ref={textareaRef}
          className="jv-source-textarea"
          value={content}
          onChange={handleTextareaChange}
          onKeyDown={handleTextareaKeyDown}
          onScroll={handleSourceScroll}
          onPaste={handlePaste}
          onClick={(event) => refreshTypeahead(contentRef.current, event.currentTarget.selectionStart ?? 0)}
          onBlur={() => window.setTimeout(() => setTypeahead(null), 120)}
          spellCheck={doc.contentType !== 'text'}
          dir={dir}
          aria-label={t('Markdown source editor', 'محرر مصدر Markdown')}
          placeholder={t('Start writing… Markdown is saved automatically.', 'ابدأ الكتابة… يُحفظ Markdown تلقائياً.')}
        />
        {typeahead && typeaheadCount > 0 && (
          <div className="jv-typeahead" role="listbox" aria-label={t('Link to note', 'رابط إلى ملاحظة')}>
            <div className="jv-typeahead-head">{t('Link to note', 'رابط إلى ملاحظة')}</div>
            {suggestions.map((suggestion, index) => (
              <button
                key={suggestion.id}
                type="button"
                role="option"
                aria-selected={typeahead.index === index}
                className={`jv-typeahead-item ${typeahead.index === index ? 'is-active' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  chooseTypeahead(index);
                }}
              >
                <NuqtaIcon name="notebook" className="w-3.5 h-3.5" />
                <span className="jv-row-label">{suggestion.title}</span>
                {suggestion.aliases.length > 0 && (
                  <span className="jv-typeahead-hint">{suggestion.aliases[0]}</span>
                )}
              </button>
            ))}
            {showCreateOption && (
              <button
                type="button"
                role="option"
                aria-selected={typeahead.index === suggestions.length}
                className={`jv-typeahead-item jv-typeahead-create ${typeahead.index === suggestions.length ? 'is-active' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  chooseTypeahead(suggestions.length);
                }}
              >
                <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
                <span className="jv-row-label">
                  {t(`Create note “${typeahead.context.query.trim()}”`, `إنشاء ملاحظة «${typeahead.context.query.trim()}»`)}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const preview = (
    <JournalPreview
      content={content}
      idPrefix={isPrimary ? 'jvp' : 'jvs'}
      resolveWikiLink={previewResolve}
      onWikiLinkClick={handleWikiClick}
      onToggleTask={handleToggleTask}
      onOpenAsset={onOpenAsset}
      onOutlineChange={isPrimary ? onOutlineChange : undefined}
      ariaLabel={t('Rendered document', 'المستند المعروض')}
      className={mode === 'reading' ? '' : 'is-compact'}
    />
  );

  const formatButton = (kind: string, label: string, icon: IconName) => (
    <button
      type="button"
      className="jv-btn"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => format(kind)}
    >
      <NuqtaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );

  return (
    <section
      ref={paneRef}
      className={`jv-pane ${isPrimary ? 'is-primary' : 'is-secondary'}`}
      dir={isAr ? 'rtl' : 'ltr'}
      aria-label={doc.title || t('Untitled', 'بدون عنوان')}
      onDragOver={handlePaneDragOver}
      onDrop={handlePaneDrop}
    >
      {isSplit && (
        <div className="jv-pane-head">
          <span className="jv-row-label">
            {isPrimary ? t('Active pane', 'اللوحة النشطة') : t('Side pane', 'اللوحة الجانبية')} · {doc.title}
          </span>
          {!isPrimary && (
            <button
              type="button"
              className="jv-btn"
              onClick={() => onOpenDoc(doc.id)}
              title={t('Make active', 'اجعلها النشطة')}
            >
              {t('Make active', 'اجعلها النشطة')}
            </button>
          )}
          {!isPrimary && (
            <button
              type="button"
              className="jv-btn jv-btn--icon"
              onClick={onCloseSplit}
              aria-label={t('Close split view', 'إغلاق العرض المقسّم')}
              title={t('Close split view', 'إغلاق العرض المقسّم')}
            >
              <NuqtaIcon name="close" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {doc.externalFileMetadata && (
        <div className="jv-banner jv-banner--warning" role="status">
          <span>
            {t('External file', 'ملف خارجي')} · {doc.externalFileMetadata.vaultName}/
            {doc.externalFileMetadata.relativePath} —{' '}
            {t('changes stay local until you save back.', 'التغييرات محلية حتى تحفظها في الملف.')}
          </span>
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={() => onSaveExternal(doc.id)}>
            <NuqtaIcon name="save" className="w-3.5 h-3.5" />
            {t('Save to file', 'حفظ في الملف')}
          </button>
        </div>
      )}

      <div className="jv-doc-header">
        <input
          className="jv-doc-title"
          value={titleDraft}
          onChange={(event) => setTitleDraft(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          dir={dir}
          placeholder={t('Untitled', 'بدون عنوان')}
          aria-label={t('Document title', 'عنوان المستند')}
        />
        <div className="jv-doc-meta">
          <span className={`jv-chip ${doc.contentType === 'text' ? '' : 'jv-chip--active'}`}>
            {doc.contentType === 'text' ? t('Plain text', 'نص عادي') : 'Markdown'}
          </span>
          {doc.dailyDate && (
            <span className="jv-daily-nav">
              <button
                type="button"
                className="jv-btn jv-btn--sm"
                onClick={() => onDailyNavigate(addDay(doc.dailyDate as string, -1))}
                title={t('Previous day', 'اليوم السابق')}
                aria-label={t('Previous day', 'اليوم السابق')}
              >
                <NuqtaIcon name="chevronLeft" className="w-3.5 h-3.5" />
              </button>
              <span className="jv-chip jv-chip--active">
                <NuqtaIcon name="calendar" className="w-3 h-3" />
                {doc.dailyDate}
              </span>
              <button
                type="button"
                className="jv-btn jv-btn--sm"
                onClick={() => onDailyNavigate(addDay(doc.dailyDate as string, 1))}
                title={t('Next day', 'اليوم التالي')}
                aria-label={t('Next day', 'اليوم التالي')}
              >
                <NuqtaIcon name="chevronRight" className="w-3.5 h-3.5" />
              </button>
            </span>
          )}
          {doc.importMetadata?.originalName && (
            <span className="jv-chip" title={doc.importMetadata.originalPath || doc.importMetadata.originalName}>
              <NuqtaIcon name="upload" className="w-3 h-3" />
              {t('Imported', 'مستورد')}: {doc.importMetadata.originalName}
            </span>
          )}
          {doc.tags.map((tag) => (
            <span key={tag} className="jv-chip">#{tag}</span>
          ))}
          <span>
            {t(`${words} words`, `${words} كلمة`)} · {content.length.toLocaleString(isAr ? 'ar-EG' : 'en-US')}{' '}
            {t('chars', 'حرف')}
          </span>
          <span>
            {t('Updated', 'آخر تحديث')} ·{' '}
            {new Date(doc.updatedAt).toLocaleString(isAr ? 'ar-EG' : 'en-GB', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </span>
          <button
            type="button"
            className="jv-btn jv-btn--sm"
            onClick={() => onUpdateMeta(doc.id, { favorite: !doc.favorite })}
            aria-pressed={doc.favorite}
            title={doc.favorite ? t('Remove favorite', 'إزالة من المفضلة') : t('Add to favorites', 'إضافة إلى المفضلة')}
          >
            <NuqtaIcon name="star" className={`w-3.5 h-3.5 ${doc.favorite ? 'jv-star-on' : ''}`} />
            {doc.favorite ? t('Favorited', 'مفضّل') : t('Favorite', 'مفضلة')}
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--sm"
            onClick={() => onUpdateMeta(doc.id, { pinned: !doc.pinned })}
            aria-pressed={doc.pinned}
            title={doc.pinned ? t('Unpin', 'إلغاء التثبيت') : t('Pin to top', 'تثبيت في الأعلى')}
          >
            <NuqtaIcon name="flag" className="w-3.5 h-3.5" />
            {doc.pinned ? t('Pinned', 'مثبّت') : t('Pin', 'تثبيت')}
          </button>
          {isSplit && !isPrimary && (
            <button
              type="button"
              className="jv-btn jv-btn--sm"
              onClick={() => onCloseSplit()}
            >
              {t('Close side pane', 'إغلاق اللوحة الجانبية')}
            </button>
          )}
        </div>
      </div>

      {mode === 'source' && (
        <div className="jv-toolbar" role="toolbar" aria-label={t('Formatting', 'التنسيق')}>
          {formatButton('h1', t('Heading 1', 'عنوان 1'), 'heading')}
          {formatButton('h2', t('Heading 2', 'عنوان 2'), 'heading')}
          {formatButton('h3', t('Heading 3', 'عنوان 3'), 'heading')}
          <span className="jv-toolbar-sep" />
          {formatButton('bold', t('Bold (Ctrl+B)', 'عريض (Ctrl+B)'), 'bold')}
          {formatButton('italic', t('Italic (Ctrl+I)', 'مائل (Ctrl+I)'), 'italic')}
          {formatButton('strike', t('Strikethrough', 'يتوسطه خط'), 'strikethrough')}
          {formatButton('code', t('Inline code', 'كود مضمّن'), 'code')}
          <span className="jv-toolbar-sep" />
          {formatButton('ul', t('Bulleted list', 'قائمة نقطية'), 'list')}
          {formatButton('ol', t('Numbered list', 'قائمة مرقّمة'), 'list-ordered')}
          {formatButton('task', t('Task list', 'قائمة مهام'), 'check-square')}
          {formatButton('quote', t('Quote', 'اقتباس'), 'quote')}
          {formatButton('codeblock', t('Code block', 'كتلة كود'), 'code')}
          {formatButton('table', t('Table', 'جدول'), 'table')}
          {formatButton('hr', t('Divider', 'فاصل'), 'minus')}
          <span className="jv-toolbar-sep" />
          {formatButton('link', t('Link (Ctrl+K)', 'رابط (Ctrl+K)'), 'link')}
          {formatButton('wikilink', t('Wiki-link [[ ]]', 'رابط داخلي [[ ]]'), 'tag')}
          <button
            type="button"
            className="jv-btn"
            title={t('Attach image or file', 'إرفاق صورة أو ملف')}
            aria-label={t('Attach image or file', 'إرفاق صورة أو ملف')}
            onClick={() => fileInputRef.current?.click()}
          >
            <NuqtaIcon name="image" className="w-3.5 h-3.5" />
          </button>
          <span className="jv-toolbar-sep" />
          <button
            type="button"
            className={`jv-btn ${findOpen ? 'is-active' : ''}`}
            aria-pressed={findOpen}
            onClick={() => setFindOpen((open) => !open)}
            title={t('Find & replace (Ctrl+F)', 'بحث واستبدال (Ctrl+F)')}
            aria-label={t('Find & replace', 'بحث واستبدال')}
          >
            <NuqtaIcon name="search" className="w-3.5 h-3.5" />
          </button>
          <span className="jv-toolbar-spacer" />
          <button
            type="button"
            className="jv-btn"
            onClick={() => onSaveNow(doc.id)}
            disabled={!dirty && saveState !== 'error'}
            title={t('Save now (Ctrl+S)', 'حفظ الآن (Ctrl+S)')}
          >
            <NuqtaIcon name="save" className="w-3.5 h-3.5" />
            <span className="jv-btn-label-wide">
              {saveState === 'error' ? t('Retry save', 'إعادة الحفظ') : t('Save', 'حفظ')}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            className="jv-hidden-input"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,.md,.markdown,.txt"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(event) => {
              const files = Array.from(event.target.files || []);
              event.target.value = '';
              if (files.length > 0) void attachFiles(files);
            }}
          />
        </div>
      )}

      {mode === 'source' && findOpen && (
        <div className="jv-findbar" role="search" aria-label={t('Find and replace', 'بحث واستبدال')}>
          <input
            type="text"
            value={findQuery}
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                handleFindNext(event.shiftKey ? -1 : 1);
              } else if (event.key === 'Escape') {
                setFindOpen(false);
              }
            }}
            placeholder={t('Find…', 'بحث…')}
            aria-label={t('Find', 'بحث')}
          />
          <button
            type="button"
            className="jv-btn jv-btn--sm"
            onClick={() => handleFindNext(-1)}
            disabled={matches.length === 0}
            aria-label={t('Previous match', 'النتيجة السابقة')}
          >
            <NuqtaIcon name="chevronDown" className="w-3.5 h-3.5 jv-flip" />
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--sm"
            onClick={() => handleFindNext(1)}
            disabled={matches.length === 0}
            aria-label={t('Next match', 'النتيجة التالية')}
          >
            <NuqtaIcon name="chevronDown" className="w-3.5 h-3.5" />
          </button>
          <span className="jv-find-count">
            {matches.length === 0
              ? t('No matches', 'لا نتائج')
              : `${Math.min(matchIndex + 1, matches.length)}/${matches.length}`}
          </span>
          <label>
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
            />
            {t('Match case', 'مطابقة الحالة')}
          </label>
          <input
            type="text"
            value={replaceQuery}
            onChange={(event) => setReplaceQuery(event.target.value)}
            placeholder={t('Replace with…', 'استبدال بـ…')}
            aria-label={t('Replace with', 'استبدال بـ')}
          />
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={handleReplaceCurrent} disabled={matches.length === 0}>
            {t('Replace', 'استبدال')}
          </button>
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={handleReplaceAll} disabled={matches.length === 0}>
            {t('All', 'الكل')}
          </button>
          <button
            type="button"
            className="jv-btn jv-btn--icon"
            onClick={() => setFindOpen(false)}
            aria-label={t('Close find bar', 'إغلاق شريط البحث')}
          >
            <NuqtaIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {saveError && (
        <div className="jv-banner jv-banner--danger" role="alert">
          <span>{saveError}</span>
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={() => onSaveNow(doc.id)}>
            {t('Retry save', 'إعادة الحفظ')}
          </button>
        </div>
      )}

      {mode === 'reading' && (
        <div className="jv-editor-scroll" ref={scrollRef} onScroll={handlePreviewScroll}>
          {preview}
        </div>
      )}

      {mode === 'source' && (
        <div className="jv-editor-scroll is-editor">
          {sourceEditor}
        </div>
      )}

      {mode === 'wysiwyg' && (
        <JournalWysiwyg
          ref={wysiwygRef}
          doc={doc}
          markdown={content}
          isAr={isAr}
          direction={dir}
          writingTools={writingTools}
          resolver={resolver}
          onBodyChange={handleWysiwygBody}
          onOutlineChange={onOutlineChange}
          onActiveHeading={onActiveHeading}
          onWikiLinkClick={onWikiLinkClick}
          onCreateAsset={onCreateAsset}
          onOpenAsset={onOpenAsset}
          onSaveNow={() => onSaveNow(doc.id)}
          onAttachmentDropHandled={onAttachmentDropHandled}
          jumpRequest={jumpRequest}
        />
      )}
    </section>
  );
};

function addDay(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + delta);
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}
