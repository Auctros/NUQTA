import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { NuqtaIcon } from '../NuqtaIcon';
import { dialogs, feedback } from '../ui';
import type { JournalAssetRecord, JournalDocument, JournalTextDirection } from '../../types';
import { journalAssetSrc } from '../../lib/journal/assets';
import { findTextMatches } from '../../lib/journal/editorAssist';
import { parseFrontmatter, type JournalOutlineItem } from '../../lib/journal/markdown';
import { createJournalExtensions } from './editorExtensions';
import { JournalWritingToolbar } from './JournalWritingToolbar';
import { JournalSlashMenu, type SlashMenuPlacement } from './JournalSlashMenu';
import { JournalSelectionToolbar, type SelectionToolbarPlacement } from './JournalSelectionToolbar';
import type { JournalResolver, WikiResolution } from '../../lib/journal/model';
import type { JournalWritingToolsMode } from '../../lib/journal/prefs';
import {
  nextCommandIndex,
  orderSlashCommands,
  searchWritingCommands,
  type WritingCommand
} from '../../lib/journal/writingCommands';
import { detectSlashCommand, selectionIsInline, type SlashCommandContext } from '../../lib/journal/slashCommands';

export interface JournalWysiwygHandle {
  focus: () => void;
  insertFiles: (files: File[]) => void;
  openFind: () => void;
}

export interface JournalWysiwygProps {
  doc: JournalDocument;
  markdown: string;
  isAr: boolean;
  direction: JournalTextDirection;
  resolver: JournalResolver;
  onBodyChange: (body: string) => void;
  onOutlineChange: (items: JournalOutlineItem[]) => void;
  onActiveHeading: (index: number) => void;
  onWikiLinkClick: (target: string, resolution: WikiResolution) => void;
  onCreateAsset: (file: File) => Promise<{ asset?: JournalAssetRecord; error?: string }>;
  onOpenAsset: (assetId: string) => void;
  onSaveNow: () => void;
  onAttachmentDropHandled: () => void;
  jumpRequest: { index: number; line: number; nonce: number } | null;
  writingTools: JournalWritingToolsMode;
}

interface TextMatch {
  from: number;
  to: number;
}

const IMPORT_EXT_RE = /\.(md|markdown|txt)$/i;

function tr(isAr: boolean, en: string, ar: string): string {
  return isAr ? ar : en;
}

function headingsOf(editor: Editor): JournalOutlineItem[] {
  const items: JournalOutlineItem[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      items.push({ id: `jvw-${pos}`, level: Number(node.attrs.level) || 2, text: node.textContent });
    }
  });
  return items;
}

function headingPositions(editor: Editor): number[] {
  const positions: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') positions.push(pos);
  });
  return positions;
}

/** Map plain-text matches back to ProseMirror positions without flattening marks. */
function findEditorMatches(editor: Editor, query: string, caseSensitive: boolean): TextMatch[] {
  if (!query) return [];
  const chunks: Array<{ text: string; from: number }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text) chunks.push({ text: node.text, from: pos });
  });
  let text = '';
  const positions: number[] = [];
  for (const chunk of chunks) {
    text += chunk.text;
    for (let i = 0; i < chunk.text.length; i += 1) positions.push(chunk.from + i);
  }
  return findTextMatches(text, query, caseSensitive)
    .map((match) => ({
      from: positions[match.start],
      to: (positions[match.end - 1] ?? positions[match.start]) + 1
    }))
    .filter((match) => Number.isInteger(match.from) && Number.isInteger(match.to));
}

function dockSafeBottom(vh: number) {
  const dock = document.querySelector('.app-dock')?.getBoundingClientRect();
  const dockClearance = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--dock-clearance').match(/([\d.]+)px/)?.[1] ?? '0'
  ) || 0;
  return dock && dock.top > vh / 2
    ? Math.min(vh - 8, dock.top - 8)
    : Math.min(vh - 8, vh - dockClearance - 8);
}

export const JournalWysiwyg = forwardRef<JournalWysiwygHandle, JournalWysiwygProps>(function JournalWysiwyg(
  {
    doc,
    markdown,
    isAr,
    direction,
    resolver,
    onBodyChange,
    onOutlineChange,
    onActiveHeading,
    onWikiLinkClick,
    onCreateAsset,
    onOpenAsset,
    onSaveNow,
    onAttachmentDropHandled,
    jumpRequest,
    writingTools
  },
  ref
) {
  const bodyFromProp = useMemo(() => parseFrontmatter(markdown).body, [markdown]);
  const initialBody = useMemo(
    () => parseFrontmatter(markdown).body,
    [markdown, doc.id, isAr, direction]
  );
  const lastEmitted = useRef(bodyFromProp);
  const lastDocRef = useRef<unknown>(null);
  const docIdRef = useRef(doc.id);
  if (docIdRef.current !== doc.id) {
    docIdRef.current = doc.id;
    lastEmitted.current = bodyFromProp;
    lastDocRef.current = null;
  }
  const editorRef = useRef<Editor | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [tick, setTick] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);
  const [slash, setSlash] = useState<SlashCommandContext | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashPlacement, setSlashPlacement] = useState<SlashMenuPlacement | null>(null);
  const [selectionToolbar, setSelectionToolbar] = useState<SelectionToolbarPlacement | null>(null);
  const slashMenuRef = useRef<HTMLDivElement | null>(null);
  const outlineSignature = useRef('');
  const lastJumpNonce = useRef(0);

  const bodyChangeRef = useRef(onBodyChange);
  const resolverRef = useRef(resolver);
  const outlineChangeRef = useRef(onOutlineChange);
  const activeHeadingRef = useRef(onActiveHeading);
  const saveRef = useRef(onSaveNow);
  const wikiClickRef = useRef(onWikiLinkClick);
  const createAssetRef = useRef(onCreateAsset);
  const openAssetRef = useRef(onOpenAsset);
  const dropHandledRef = useRef(onAttachmentDropHandled);
  useEffect(() => {
    bodyChangeRef.current = onBodyChange;
    resolverRef.current = resolver;
    outlineChangeRef.current = onOutlineChange;
    activeHeadingRef.current = onActiveHeading;
    saveRef.current = onSaveNow;
    wikiClickRef.current = onWikiLinkClick;
    createAssetRef.current = onCreateAsset;
    openAssetRef.current = onOpenAsset;
    dropHandledRef.current = onAttachmentDropHandled;
  }, [
    onBodyChange,
    resolver,
    onOutlineChange,
    onActiveHeading,
    onSaveNow,
    onWikiLinkClick,
    onCreateAsset,
    onOpenAsset,
    onAttachmentDropHandled
  ]);

  const extensions = useMemo(() => createJournalExtensions(isAr), [isAr]);
  const slashResults = useMemo(
    () => orderSlashCommands(searchWritingCommands(slash?.query ?? '')),
    [slash?.query]
  );
  const slashResultsRef = useRef(slashResults);
  const slashIndexRef = useRef(slashIndex);
  const slashRef = useRef(slash);
  slashResultsRef.current = slashResults;
  slashIndexRef.current = slashIndex;
  slashRef.current = slash;

  const emit = useCallback((current: Editor) => {
    const body = current.getMarkdown();
    if (body === lastEmitted.current) return;
    lastEmitted.current = body;
    bodyChangeRef.current(body);
    const items = headingsOf(current);
    const signature = JSON.stringify(items);
    if (signature !== outlineSignature.current) {
      outlineSignature.current = signature;
      outlineChangeRef.current(items);
    }
    setTick((value) => value + 1);
  }, []);

  const insertFiles = useCallback(
    async (files: File[]) => {
      const current = editorRef.current;
      if (!current || files.length === 0) return;
      for (const file of files) {
        const result = await createAssetRef.current(file);
        if (!result.asset) {
          const reason =
            result.error === 'too_large'
              ? tr(isAr, 'File is larger than the 12 MB attachment limit.', 'الملف أكبر من حد المرفقات 12 ميجابايت.')
              : result.error === 'unsupported_type'
                ? tr(isAr, 'This attachment type is not supported.', 'نوع المرفق غير مدعوم.')
                : tr(isAr, 'Could not read the attachment.', 'تعذّرت قراءة المرفق.');
          feedback.error(`${file.name}: ${reason}`);
          continue;
        }
        const asset = result.asset;
        if (asset.kind === 'image' || asset.mime.startsWith('image/')) {
          current
            .chain()
            .focus()
            .insertContent([
              {
                type: 'image',
                attrs: {
                  src: journalAssetSrc(asset.id),
                  assetId: asset.id,
                  alt: asset.name,
                  caption: null,
                  align: 'center'
                }
              },
              { type: 'paragraph' }
            ])
            .run();
        } else {
          const label = asset.name.replace(/[[\]]/g, '');
          current
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text: label,
              marks: [{ type: 'link', attrs: { href: journalAssetSrc(asset.id) } }]
            })
            .run();
        }
      }
      feedback.success(tr(isAr, 'Attachment inserted into the note', 'أُدرج المرفق في الملاحظة'));
    },
    [isAr]
  );

  const promptLink = useCallback(async () => {
    const current = editorRef.current;
    if (!current) return;
    const previous = String(current.getAttributes('link').href ?? '');
    const href = await dialogs.prompt({
      title: tr(isAr, 'Link', 'رابط'),
      description: tr(
        isAr,
        'Add a link to the selected text. Leave it empty to remove the link.',
        'أضف رابطًا للنص المحدد. اتركه فارغًا لإزالة الرابط.'
      ),
      inputLabel: tr(isAr, 'URL', 'العنوان'),
      placeholder: 'https://',
      initialValue: previous,
      confirmLabel: tr(isAr, 'Save', 'حفظ'),
      cancelLabel: tr(isAr, 'Cancel', 'إلغاء')
    });
    if (href === null) return;
    if (!href.trim()) {
      current.chain().focus().unsetLink().run();
      return;
    }
    const value = href.trim();
    if (current.state.selection.empty) {
      current
        .chain()
        .focus()
        .insertContent({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href: value } }] })
        .run();
    } else {
      current.chain().focus().extendMarkRange('link').setLink({ href: value }).run();
    }
  }, [isAr]);

  const promptWikiLink = useCallback(async () => {
    const current = editorRef.current;
    if (!current) return;
    const target = await dialogs.prompt({
      title: tr(isAr, 'Wiki link', 'رابط صفحة'),
      description: tr(isAr, 'Type the title of an existing or new page.', 'اكتب عنوان صفحة موجودة أو جديدة.'),
      inputLabel: tr(isAr, 'Page title', 'عنوان الصفحة'),
      initialValue: current.getAttributes('wikiLink').target ? String(current.getAttributes('wikiLink').target) : '',
      confirmLabel: tr(isAr, 'Insert', 'إدراج'),
      cancelLabel: tr(isAr, 'Cancel', 'إلغاء')
    });
    if (target === null || !target.trim()) return;
    const value = target.trim();
    if (current.state.selection.empty) {
      current
        .chain()
        .focus()
        .insertContent({ type: 'text', text: value, marks: [{ type: 'wikiLink', attrs: { target: value } }] })
        .run();
    } else {
      current.chain().focus().setMark('wikiLink', { target: value }).run();
    }
  }, [isAr]);

  const promptImageAttribute = useCallback(
    async (attribute: 'alt' | 'caption') => {
      const current = editorRef.current;
      if (!current) return;
      const value = await dialogs.prompt({
        title: attribute === 'alt' ? tr(isAr, 'Image alt text', 'النص البديل للصورة') : tr(isAr, 'Image caption', 'تعليق الصورة'),
        inputLabel: attribute === 'alt' ? tr(isAr, 'Alt text', 'النص البديل') : tr(isAr, 'Caption', 'التعليق'),
        initialValue: String(current.getAttributes('image')[attribute] ?? ''),
        confirmLabel: tr(isAr, 'Save', 'حفظ'),
        cancelLabel: tr(isAr, 'Cancel', 'إلغاء')
      });
      if (value === null) return;
      current.chain().focus().updateAttributes('image', { [attribute]: value.trim() || null }).run();
    },
    [isAr]
  );

  const promptImageUrl = useCallback(async () => {
    const current = editorRef.current;
    if (!current) return;
    const url = await dialogs.prompt({
      title: tr(isAr, 'Image from URL', 'صورة من رابط'),
      description: tr(
        isAr,
        'The link stays in the Markdown. Remote images are only loaded when you choose to load them.',
        'يبقى الرابط في Markdown. لا تُحمّل الصور البعيدة إلا عندما تختار تحميلها.'
      ),
      inputLabel: tr(isAr, 'Image URL', 'رابط الصورة'),
      placeholder: 'https://',
      confirmLabel: tr(isAr, 'Insert', 'إدراج'),
      cancelLabel: tr(isAr, 'Cancel', 'إلغاء')
    });
    if (url === null || !url.trim()) return;
    const value = url.trim();
    if (!/^https?:\/\//i.test(value)) {
      feedback.error(tr(isAr, 'Use an http(s) image link.', 'استخدم رابط صورة http(s).'));
      return;
    }
    current.chain().focus().insertContent([
      { type: 'image', attrs: { src: value, alt: '', caption: null, align: 'center' } },
      { type: 'paragraph' }
    ]).run();
  }, [isAr]);

  const onReplacePicked = useCallback(
    async (file: File | undefined) => {
      const current = editorRef.current;
      if (!current || !file) return;
      const result = await createAssetRef.current(file);
      if (!result.asset) {
        feedback.error(tr(isAr, 'That image could not be read.', 'لم نتمكن من قراءة هذه الصورة.'));
        return;
      }
      current.chain().focus().updateAttributes('image', {
        src: journalAssetSrc(result.asset.id),
        assetId: result.asset.id,
        alt: result.asset.name,
        width: null
      }).run();
    },
    [isAr]
  );

  const syncSlash = useCallback((current: Editor) => {
    const next = detectSlashCommand(current);
    setSlash((previous) => {
      if (!next) return previous ? null : previous;
      if (previous && previous.from === next.from && previous.to === next.to && previous.query === next.query) {
        return previous;
      }
      return next;
    });
  }, []);

  const syncSelectionToolbar = useCallback((current: Editor) => {
    const selection = current.state.selection;
    if (!selection || selection.empty || !selectionIsInline(current)) {
      setSelectionToolbar(null);
      return;
    }
    try {
      const start = current.view.coordsAtPos(selection.from);
      const end = current.view.coordsAtPos(selection.to);
      const domSelection = window.getSelection();
      const domRange = domSelection && domSelection.rangeCount > 0 ? domSelection.getRangeAt(0) : null;
      // A range's bounding box can include the paragraph's full RTL line width.
      // Tight text rects keep the toolbar centred over the words.
      const textRects = domRange
        ? Array.from(domRange.getClientRects()).filter((rect) => rect.width > 1 && rect.height > 0)
        : [];
      const lastRect = textRects[textRects.length - 1];
      const rect = lastRect
        ? { left: lastRect.left, right: lastRect.right, top: lastRect.top, bottom: lastRect.bottom }
        : null;
      const viewport = window.visualViewport;
      const vw = viewport?.width ?? window.innerWidth;
      const vh = viewport?.height ?? window.innerHeight;
      const safeBottom = dockSafeBottom(vh);
      const toolbar = current.view.dom.closest('.jv-wysiwyg')?.querySelector('.jv-writing-toolbar');
      const toolbarBottom = toolbar?.getBoundingClientRect().bottom ?? 0;
      const anchorTop = rect?.top ?? start.top;
      const anchorBottom = rect?.bottom ?? end.bottom;
      const anchorCenter = rect ? (rect.left + rect.right) / 2 : (start.left + end.right) / 2;
      const halfWidth = 92;
      const left = Math.min(Math.max(halfWidth + 4, anchorCenter), Math.max(halfWidth + 4, vw - halfWidth - 4));
      const above = anchorTop > Math.max(52, toolbarBottom + 41) && anchorBottom + 45 > safeBottom;
      const top = above ? anchorTop - 8 : anchorBottom + 8;
      const placement: SelectionToolbarPlacement = { left, top: Math.min(Math.max(8, top), Math.max(8, safeBottom - 41)), placement: above ? 'above' : 'below' };
      setSelectionToolbar((previous) =>
        previous && previous.left === placement.left && previous.top === placement.top && previous.placement === placement.placement
          ? previous
          : placement
      );
    } catch {
      setSelectionToolbar(null);
    }
  }, []);

  const runCommand = useCallback(
    (command: WritingCommand, range?: { from: number; to: number }) => {
      const current = editorRef.current;
      if (!current) return;
      command.run({
        editor: current,
        isAr,
        range,
        openFilePicker: () => fileInputRef.current?.click(),
        promptLink: () => void promptLink(),
        promptWikiLink: () => void promptWikiLink(),
        promptImageUrl: () => void promptImageUrl()
      });
    },
    [isAr, promptImageUrl, promptLink, promptWikiLink]
  );

  const executeSlashRef = useRef<(command: WritingCommand) => void>(() => {});
  const executeSlash = useCallback(
    (command: WritingCommand) => {
      const range = slashRef.current;
      setSlash(null);
      setSlashIndex(0);
      setSlashPlacement(null);
      runCommand(command, range ? { from: range.from, to: range.to } : undefined);
    },
    [runCommand]
  );
  executeSlashRef.current = executeSlash;

  const handleEditorKeyDown = (event: KeyboardEvent) => {
    const activeSlash = slashRef.current;
    if (activeSlash) {
      const results = slashResultsRef.current;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((index) => nextCommandIndex(index, results.length, event.key === 'ArrowDown' ? 1 : -1));
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const chosen = results[Math.min(slashIndexRef.current, Math.max(0, results.length - 1))];
        if (chosen) executeSlashRef.current(chosen);
        return true;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlash(null);
        setSlashPlacement(null);
        return true;
      }
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveRef.current();
      return true;
    }
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      setFindOpen(true);
      return true;
    }
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      void promptLink();
      return true;
    }
    return false;
  };

  const editor = useEditor(
    {
      extensions,
      content: initialBody,
      contentType: 'markdown',
      editable: true,
      immediatelyRender: false,
      editorProps: {
        attributes: {
          class: 'nqj-tiptap',
          dir: direction === 'rtl' ? 'rtl' : direction === 'ltr' ? 'ltr' : 'auto',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': tr(isAr, 'Journal document editor', 'محرر مستند اليوميات'),
          spellcheck: 'true'
        },
        handleClick: (_view, _pos, event) => {
          const target = event.target as HTMLElement | null;
          const wikiEl = target?.closest('[data-wiki-target]') as HTMLElement | null;
          if (wikiEl) {
            const value = wikiEl.getAttribute('data-wiki-target') || '';
            wikiClickRef.current(value, resolverRef.current(value));
            return true;
          }
          const assetEl = target?.closest('a[href^="nuqta-asset://"]') as HTMLAnchorElement | null;
          if (assetEl) {
            event.preventDefault();
            const id = assetEl.getAttribute('href')?.slice('nuqta-asset://'.length);
            if (id) openAssetRef.current(id);
            return true;
          }
          return false;
        },
        handleKeyDown: (_view, event) => handleEditorKeyDown(event),
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (files.length === 0) return false;
          event.preventDefault();
          void insertFiles(files);
          return true;
        },
        handleDrop: (_view, event) => {
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (files.length === 0) return false;
          if (files.some((file) => IMPORT_EXT_RE.test(file.name))) return false;
          event.preventDefault();
          event.stopPropagation();
          dropHandledRef.current();
          void insertFiles(files);
          return true;
        }
      },
      onUpdate: ({ editor: current }) => {
        emit(current);
        syncSlash(current);
      },
      onSelectionUpdate: ({ editor: current }) => {
        setTick((value) => value + 1);
        syncSlash(current);
      },
      onTransaction: ({ editor: current }) => {
        setTick((value) => value + 1);
        syncSlash(current);
        if (current.state.doc === lastDocRef.current) return;
        lastDocRef.current = current.state.doc;
        emit(current);
      },
      onBlur: () => {
        setSelectionToolbar(null);
        setSlash(null);
        setSlashPlacement(null);
      }
    },
    [doc.id, isAr, direction]
  );

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    const bump = () => {
      setTick((value) => value + 1);
      syncSelectionToolbar(editor);
    };
    editor.on('selectionUpdate', bump);
    editor.on('transaction', bump);
    const scroller = scrollRef.current;
    const onScroll = () => setSelectionToolbar(null);
    scroller?.addEventListener('scroll', onScroll, { passive: true });
    const onResize = () => {
      setSelectionToolbar(null);
      syncSlash(editor);
    };
    window.addEventListener('resize', onResize);
    const items = headingsOf(editor);
    outlineSignature.current = JSON.stringify(items);
    outlineChangeRef.current(items);
    return () => {
      editor.off('selectionUpdate', bump);
      editor.off('transaction', bump);
      scroller?.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [editor, syncSelectionToolbar, syncSlash]);

  /* Keep external changes (conflict reload, draft recovery) in sync without
     resetting the document while the person is typing. */
  useEffect(() => {
    if (!editor) return;
    if (bodyFromProp === lastEmitted.current) return;
    lastEmitted.current = bodyFromProp;
    editor.commands.setContent(bodyFromProp, { contentType: 'markdown', emitUpdate: false });
    const items = headingsOf(editor);
    outlineSignature.current = JSON.stringify(items);
    outlineChangeRef.current(items);
  }, [editor, bodyFromProp]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editorRef.current?.commands.focus(),
      insertFiles: (files) => void insertFiles(files),
      openFind: () => setFindOpen(true)
    }),
    [insertFiles]
  );

  const selectionNode = editor?.state.selection && 'node' in editor.state.selection ? (editor.state.selection.node as { type?: { name?: string } } | null) : null;
  const imageSelected = selectionNode?.type?.name === 'image';
  const selectedSlashCommand = slash ? slashResults[Math.min(slashIndex, Math.max(0, slashResults.length - 1))] : undefined;

  const matches = useMemo(
    () => (editor ? findEditorMatches(editor, findQuery, caseSensitive) : []),
    // The transaction tick keeps the count current while text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, findQuery, caseSensitive, tick]
  );

  useEffect(() => {
    setMatchIndex(0);
  }, [findQuery, caseSensitive]);

  const focusMatch = (index: number) => {
    if (!editor || matches.length === 0) return;
    const safe = ((index % matches.length) + matches.length) % matches.length;
    editor.chain().focus().setTextSelection(matches[safe]).scrollIntoView().run();
    setMatchIndex(safe);
  };

  const replaceCurrent = () => {
    if (!editor || matches.length === 0) return;
    const safe = Math.min(Math.max(0, matchIndex), matches.length - 1);
    editor.chain().focus().insertContentAt(matches[safe], replaceQuery).run();
    setTick((value) => value + 1);
  };

  const replaceAll = () => {
    if (!editor || matches.length === 0) return;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      editor.chain().insertContentAt(matches[i], replaceQuery).run();
    }
    setTick((value) => value + 1);
    feedback.success(tr(isAr, `${matches.length} replaced`, `تم استبدال ${matches.length}`));
  };

  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const headings = Array.from(container.querySelectorAll('.nqj-tiptap h1, .nqj-tiptap h2, .nqj-tiptap h3'));
    if (headings.length === 0) {
      activeHeadingRef.current(-1);
      return;
    }
    const top = container.getBoundingClientRect().top + 64;
    let index = 0;
    headings.forEach((heading, i) => {
      if (heading.getBoundingClientRect().top <= top) index = i;
    });
    activeHeadingRef.current(index);
  }, []);

  useEffect(() => {
    if (!jumpRequest || jumpRequest.nonce === lastJumpNonce.current) return;
    const current = editorRef.current;
    if (!current) return;
    lastJumpNonce.current = jumpRequest.nonce;
    const pos = headingPositions(current)[jumpRequest.index];
    if (typeof pos === 'number') {
      current.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
    }
  }, [jumpRequest]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slash?.query]);

  useEffect(() => {
    setSlash(null);
    setSlashPlacement(null);
    setSelectionToolbar(null);
  }, [doc.id]);

  useEffect(() => {
    if (!slash || !editor) {
      setSlashPlacement(null);
      return;
    }
    const update = () => {
      try {
        const coords = editor.view.coordsAtPos(slash.to);
        const viewport = window.visualViewport;
        const vh = viewport?.height ?? window.innerHeight;
        const vw = viewport?.width ?? window.innerWidth;
        const safeBottom = dockSafeBottom(vh);
        const menuHeight = Math.min(342, vh - 24);
        const spaceAbove = coords.top - 8;
        const spaceBelow = safeBottom - coords.bottom - 8;
        const above = spaceAbove >= menuHeight && spaceBelow < 240;
        const maxHeight = Math.max(120, Math.min(menuHeight, above ? spaceAbove : spaceBelow));
        const left = Math.min(Math.max(12, coords.left), Math.max(12, vw - 316));
        setSlashPlacement(
          above
            ? { left, bottom: Math.max(8, vh - coords.top + 8), maxHeight, placement: 'above' }
            : { left, top: Math.max(8, Math.min(coords.bottom + 6, safeBottom - maxHeight)), maxHeight, placement: 'below' }
        );
      } catch {
        setSlashPlacement({ left: 12, top: 96, placement: 'below' });
      }
    };
    update();
    const scroller = scrollRef.current;
    scroller?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      scroller?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [editor, slash?.from, slash?.to]);

  useEffect(() => {
    if (!slash || !editor) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (slashMenuRef.current?.contains(target)) return;
      if (editor.view.dom.contains(target)) return;
      setSlash(null);
      setSlashPlacement(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [editor, slash]);

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const selected = selectedSlashCommand;
    if (slash && selected) dom.setAttribute('aria-activedescendant', `jv-slash-option-${selected.id}`);
    else dom.removeAttribute('aria-activedescendant');
    return () => dom.removeAttribute('aria-activedescendant');
  }, [editor, slash, selectedSlashCommand]);

  return (
    <div className="jv-wysiwyg" data-testid="journal-wysiwyg">
      <input
        ref={fileInputRef}
        type="file"
        className="jv-hidden-input"
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,.md,.markdown,.txt"
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          void insertFiles(files);
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        className="jv-hidden-input"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void onReplacePicked(file);
        }}
      />

      {writingTools !== 'slash' && editor && (
        <JournalWritingToolbar
          editor={editor}
          isAr={isAr}
          mode={writingTools}
          onRun={(command) => runCommand(command)}
          onFind={() => setFindOpen((open) => !open)}
          onSave={() => saveRef.current()}
          findOpen={findOpen}
        />
      )}

      {imageSelected && (
        <div className="jv-image-tools" role="group" aria-label={tr(isAr, 'Image tools', 'أدوات الصورة')}>
          <button type="button" className="jv-btn jv-btn--sm" onMouseDown={(event) => event.preventDefault()} onClick={() => void promptImageAttribute('alt')}>
            {tr(isAr, 'Alt text', 'نص بديل')}
          </button>
          <button type="button" className="jv-btn jv-btn--sm" onMouseDown={(event) => event.preventDefault()} onClick={() => void promptImageAttribute('caption')}>
            {tr(isAr, 'Caption', 'تعليق')}
          </button>
          <button type="button" className="jv-btn jv-btn--sm" onMouseDown={(event) => event.preventDefault()} onClick={() => replaceInputRef.current?.click()}>
            {tr(isAr, 'Replace', 'استبدال')}
          </button>
          <button type="button" className="jv-btn jv-btn--sm" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().deleteSelection().run()}>
            {tr(isAr, 'Remove', 'حذف')}
          </button>
        </div>
      )}

      {findOpen && (
        <div className="jv-findbar" role="search" aria-label={tr(isAr, 'Find and replace', 'بحث واستبدال')}>
          <input
            type="text"
            value={findQuery}
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                focusMatch(matchIndex + (event.shiftKey ? -1 : 1));
              } else if (event.key === 'Escape') {
                setFindOpen(false);
              }
            }}
            placeholder={tr(isAr, 'Find…', 'بحث…')}
            aria-label={tr(isAr, 'Find', 'بحث')}
          />
          <button type="button" className="jv-btn jv-btn--sm" onClick={() => focusMatch(matchIndex - 1)} disabled={matches.length === 0} aria-label={tr(isAr, 'Previous match', 'النتيجة السابقة')}>
            <NuqtaIcon name="chevronDown" className="w-3.5 h-3.5 jv-flip" />
          </button>
          <button type="button" className="jv-btn jv-btn--sm" onClick={() => focusMatch(matchIndex + 1)} disabled={matches.length === 0} aria-label={tr(isAr, 'Next match', 'النتيجة التالية')}>
            <NuqtaIcon name="chevronDown" className="w-3.5 h-3.5" />
          </button>
          <span className="jv-find-count">
            {matches.length === 0 ? tr(isAr, 'No matches', 'لا نتائج') : `${Math.min(matchIndex + 1, matches.length)}/${matches.length}`}
          </span>
          <label>
            <input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} />
            {tr(isAr, 'Match case', 'مطابقة الحالة')}
          </label>
          <input
            type="text"
            value={replaceQuery}
            onChange={(event) => setReplaceQuery(event.target.value)}
            placeholder={tr(isAr, 'Replace with…', 'استبدال بـ…')}
            aria-label={tr(isAr, 'Replace with', 'استبدال بـ')}
          />
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={replaceCurrent} disabled={matches.length === 0}>
            {tr(isAr, 'Replace', 'استبدال')}
          </button>
          <button type="button" className="jv-btn jv-btn--sm jv-btn--ghost" onClick={replaceAll} disabled={matches.length === 0}>
            {tr(isAr, 'All', 'الكل')}
          </button>
          <button type="button" className="jv-btn jv-btn--icon" onClick={() => setFindOpen(false)} aria-label={tr(isAr, 'Close find bar', 'إغلاق شريط البحث')}>
            <NuqtaIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {slash && slashPlacement && (
        <JournalSlashMenu
          ref={slashMenuRef}
          commands={slashResults}
          query={slash.query}
          selectedIndex={slashIndex}
          isAr={isAr}
          placement={slashPlacement}
          onSelect={executeSlash}
          onHover={setSlashIndex}
        />
      )}

      {editor && selectionToolbar && (
        <JournalSelectionToolbar
          editor={editor}
          isAr={isAr}
          placement={selectionToolbar}
          onRun={(command) => runCommand(command)}
        />
      )}

      <div className="jv-wysiwyg-scroll" ref={scrollRef} onScroll={handleScroll}>
        <EditorContent editor={editor} dir={direction} className="jv-preview jv-wysiwyg-doc" />
      </div>
    </div>
  );
});
