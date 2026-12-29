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
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { dialogs, feedback } from '../ui';
import type { JournalAssetRecord, JournalDocument, JournalTextDirection } from '../../types';
import { journalAssetSrc } from '../../lib/journal/assets';
import { findTextMatches } from '../../lib/journal/editorAssist';
import { parseFrontmatter, type JournalOutlineItem } from '../../lib/journal/markdown';
import { createJournalExtensions } from './editorExtensions';
import type { JournalResolver, WikiResolution } from '../../lib/journal/model';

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

const ToolbarButton: React.FC<{
  icon: IconName;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}> = ({ icon, label, active, disabled, onClick, children }) => (
  <button
    type="button"
    className={`jv-btn ${active ? 'is-active' : ''}`}
    aria-label={label}
    aria-pressed={active ? true : undefined}
    title={label}
    disabled={disabled}
    onMouseDown={(event) => event.preventDefault()}
    onClick={onClick}
  >
    <NuqtaIcon name={icon} className="w-3.5 h-3.5" />
    {children}
  </button>
);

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
    jumpRequest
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
    current.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run();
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
        handleKeyDown: (_view, event) => {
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
        },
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
      onUpdate: ({ editor: current }) => emit(current),
      onSelectionUpdate: () => setTick((value) => value + 1),
      onTransaction: ({ editor: current }) => {
        setTick((value) => value + 1);
        if (current.state.doc === lastDocRef.current) return;
        lastDocRef.current = current.state.doc;
        emit(current);
      }
    },
    [doc.id, isAr, direction]
  );

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    const bump = () => setTick((value) => value + 1);
    editor.on('selectionUpdate', bump);
    editor.on('transaction', bump);
    const items = headingsOf(editor);
    outlineSignature.current = JSON.stringify(items);
    outlineChangeRef.current(items);
    return () => {
      editor.off('selectionUpdate', bump);
      editor.off('transaction', bump);
    };
  }, [editor]);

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

  const active = (name: string, attrs?: Record<string, unknown>) => Boolean(editor?.isActive(name, attrs));
  const selectionNode = editor?.state.selection && 'node' in editor.state.selection ? (editor.state.selection.node as { type?: { name?: string } } | null) : null;
  const imageSelected = selectionNode?.type?.name === 'image';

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

      <div className="jv-toolbar jv-wysiwyg-toolbar" role="toolbar" aria-label={tr(isAr, 'Formatting', 'التنسيق')}>
        <ToolbarButton icon="heading" label={tr(isAr, 'Heading 1', 'عنوان 1')} active={active('heading', { level: 1 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}><span className="jv-heading-glyph">1</span></ToolbarButton>
        <ToolbarButton icon="heading" label={tr(isAr, 'Heading 2', 'عنوان 2')} active={active('heading', { level: 2 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><span className="jv-heading-glyph">2</span></ToolbarButton>
        <ToolbarButton icon="heading" label={tr(isAr, 'Heading 3', 'عنوان 3')} active={active('heading', { level: 3 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}><span className="jv-heading-glyph">3</span></ToolbarButton>
        <span className="jv-toolbar-sep" />
        <ToolbarButton icon="bold" label={tr(isAr, 'Bold (Ctrl+B)', 'عريض (Ctrl+B)')} active={active('bold')} onClick={() => editor?.chain().focus().toggleBold().run()} />
        <ToolbarButton icon="italic" label={tr(isAr, 'Italic (Ctrl+I)', 'مائل (Ctrl+I)')} active={active('italic')} onClick={() => editor?.chain().focus().toggleItalic().run()} />
        <button
          type="button"
          className={`jv-btn ${active('underline') ? 'is-active' : ''}`}
          aria-label={tr(isAr, 'Underline (Ctrl+U)', 'تحته خط (Ctrl+U)')}
          aria-pressed={active('underline') || undefined}
          title={tr(isAr, 'Underline (Ctrl+U)', 'تحته خط (Ctrl+U)')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
        >
          <span className="jv-format-glyph">U</span>
        </button>
        <ToolbarButton icon="strikethrough" label={tr(isAr, 'Strikethrough', 'يتوسطه خط')} active={active('strike')} onClick={() => editor?.chain().focus().toggleStrike().run()} />
        <ToolbarButton icon="code" label={tr(isAr, 'Inline code', 'كود مضمّن')} active={active('code')} onClick={() => editor?.chain().focus().toggleCode().run()} />
        <span className="jv-toolbar-sep" />
        <ToolbarButton icon="align-left" label={tr(isAr, 'Align start', 'محاذاة البداية')} active={Boolean(editor?.isActive({ textAlign: 'left' }))} onClick={() => editor?.chain().focus().setTextAlign('left').run()} />
        <ToolbarButton icon="align-center" label={tr(isAr, 'Align center', 'توسيط')} active={Boolean(editor?.isActive({ textAlign: 'center' }))} onClick={() => editor?.chain().focus().setTextAlign('center').run()} />
        <ToolbarButton icon="align-right" label={tr(isAr, 'Align end', 'محاذاة النهاية')} active={Boolean(editor?.isActive({ textAlign: 'right' }))} onClick={() => editor?.chain().focus().setTextAlign('right').run()} />
        <span className="jv-toolbar-sep" />
        <ToolbarButton icon="list" label={tr(isAr, 'Bulleted list', 'قائمة نقطية')} active={active('bulletList')} onClick={() => editor?.chain().focus().toggleBulletList().run()} />
        <ToolbarButton icon="list-ordered" label={tr(isAr, 'Numbered list', 'قائمة مرقّمة')} active={active('orderedList')} onClick={() => editor?.chain().focus().toggleOrderedList().run()} />
        <ToolbarButton icon="check-square" label={tr(isAr, 'Task list', 'قائمة مهام')} active={active('taskList')} onClick={() => editor?.chain().focus().toggleTaskList().run()} />
        <ToolbarButton icon="quote" label={tr(isAr, 'Quote', 'اقتباس')} active={active('blockquote')} onClick={() => editor?.chain().focus().toggleBlockquote().run()} />
        <ToolbarButton icon="code" label={tr(isAr, 'Code block', 'كتلة كود')} active={active('codeBlock')} onClick={() => editor?.chain().focus().toggleCodeBlock().run()} />
        <ToolbarButton icon="table" label={tr(isAr, 'Insert table', 'إدراج جدول')} onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <ToolbarButton icon="minus" label={tr(isAr, 'Divider', 'فاصل')} onClick={() => editor?.chain().focus().setHorizontalRule().run()} />
        <span className="jv-toolbar-sep" />
        <ToolbarButton icon="link" label={tr(isAr, 'Link (Ctrl+K)', 'رابط (Ctrl+K)')} active={active('link')} onClick={() => void promptLink()} />
        <ToolbarButton icon="tag" label={tr(isAr, 'Wiki-link [[ ]]', 'رابط داخلي [[ ]]')} active={active('wikiLink')} onClick={() => void promptWikiLink()} />
        <ToolbarButton icon="image" label={tr(isAr, 'Insert image or attachment', 'إدراج صورة أو مرفق')} onClick={() => fileInputRef.current?.click()} />
        <button type="button" className="jv-btn jv-btn--text" onMouseDown={(event) => event.preventDefault()} onClick={() => void promptImageUrl()} title={tr(isAr, 'Image from URL', 'صورة من رابط')} aria-label={tr(isAr, 'Image from URL', 'صورة من رابط')}>URL</button>
        <ToolbarButton icon="undo" label={tr(isAr, 'Undo', 'تراجع')} disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()} />
        <ToolbarButton icon="redo" label={tr(isAr, 'Redo', 'إعادة')} disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()} />
        <span className="jv-toolbar-spacer" />
        <ToolbarButton icon="search" label={tr(isAr, 'Find & replace (Ctrl+F)', 'بحث واستبدال (Ctrl+F)')} active={findOpen} onClick={() => setFindOpen((open) => !open)} />
        <ToolbarButton icon="save" label={tr(isAr, 'Save now (Ctrl+S)', 'حفظ الآن (Ctrl+S)')} onClick={() => saveRef.current()} />
      </div>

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

      <div className="jv-wysiwyg-scroll" ref={scrollRef} onScroll={handleScroll}>
        <EditorContent editor={editor} dir={direction} className="jv-preview jv-wysiwyg-doc" />
      </div>
    </div>
  );
});
