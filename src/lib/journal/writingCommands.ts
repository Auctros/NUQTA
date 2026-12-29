import type { Editor } from '@tiptap/core';
import type { IconName } from '../../components/NuqtaIcon';

/**
 * One vocabulary for every writing surface: the permanent toolbar, the hybrid
 * toolbar, the slash menu, the selection toolbar and the keyboard shortcuts.
 * Commands are deliberately thin wrappers over existing Tiptap chains so the
 * editor keeps one document, one history and one Markdown source of truth.
 */

export type WritingCommandCategory = 'text' | 'lists' | 'media' | 'structure' | 'code' | 'journal';
export type WritingToolbarGroup = 'block' | 'inline' | 'insert' | 'lists' | 'align' | 'history' | 'utility';

export interface TextRange {
  from: number;
  to: number;
}

export interface WritingCommandContext {
  editor: Editor;
  isAr: boolean;
  /** When present, the slash trigger and query are removed before executing. */
  range?: TextRange;
  openFilePicker: () => void;
  promptLink: () => void;
  promptWikiLink: () => void;
  promptImageUrl: () => void;
}

interface Bi {
  en: string;
  ar: string;
}

export interface WritingCommand {
  id: string;
  label: Bi;
  description?: Bi;
  category: WritingCommandCategory;
  toolbarGroup?: WritingToolbarGroup;
  icon: IconName;
  aliases: string[];
  shortcut?: string;
  /** Include in the slash menu. */
  slash?: boolean;
  /** Include in the contextual selection toolbar. */
  selection?: boolean;
  /** Include in the minimal hybrid toolbar. */
  hybrid?: boolean;
  isActive?: (editor: Editor) => boolean;
  isEnabled?: (editor: Editor) => boolean;
  run: (context: WritingCommandContext) => void;
}

const heading = (level: 1 | 2 | 3) => (editor: Editor) => editor.isActive('heading', { level });

function chainWithRange(context: WritingCommandContext) {
  const chain = context.editor.chain().focus();
  return context.range ? chain.deleteRange(context.range) : chain;
}

function clearRange(context: WritingCommandContext) {
  if (context.range && context.range.to > context.range.from) {
    context.editor.chain().focus().deleteRange(context.range).run();
  }
}

const paragraph: WritingCommand = {
  id: 'paragraph',
  label: { en: 'Paragraph', ar: 'فقرة' },
  description: { en: 'Plain body text', ar: 'نص عادي' },
  category: 'text',
  toolbarGroup: 'block',
  icon: 'text',
  aliases: ['paragraph', 'text', 'body', 'فقرة', 'نص', 'پاراگراف'],
  slash: true,
  isActive: (editor) => editor.isActive('paragraph'),
  isEnabled: (editor) => editor.can().setParagraph(),
  run: (context) => {
    chainWithRange(context).setParagraph().run();
  }
};

const headingCommand = (level: 1 | 2 | 3): WritingCommand => ({
  id: `heading${level}`,
  label: { en: `Heading ${level}`, ar: `عنوان ${level}` },
  description: { en: `Large section heading ${level}`, ar: `عنوان قسم ${level}` },
  category: 'text',
  toolbarGroup: 'block',
  icon: 'heading',
  aliases: ['heading', 'title', 'h' + level, `heading ${level}`, 'عنوان', `عنوان ${level}`, `عنوان${level}`],
  slash: true,
  isActive: heading(level),
  isEnabled: (editor) => editor.can().toggleHeading({ level }),
  run: (context) => {
    chainWithRange(context).toggleHeading({ level }).run();
  }
});

const quote: WritingCommand = {
  id: 'quote',
  label: { en: 'Quote', ar: 'اقتباس' },
  description: { en: 'A quoted passage', ar: 'مقطع مقتبس' },
  category: 'text',
  toolbarGroup: 'block',
  icon: 'quote',
  aliases: ['quote', 'blockquote', 'citation', 'اقتباس', 'اقتباس نص'],
  slash: true,
  isActive: (editor) => editor.isActive('blockquote'),
  isEnabled: (editor) => editor.can().toggleBlockquote(),
  run: (context) => {
    chainWithRange(context).toggleBlockquote().run();
  }
};

const codeBlock: WritingCommand = {
  id: 'codeBlock',
  label: { en: 'Code block', ar: 'كتلة كود' },
  description: { en: 'A monospace code block', ar: 'كتلة نص برمجي' },
  category: 'code',
  toolbarGroup: 'block',
  icon: 'code',
  aliases: ['code', 'code block', 'pre', 'snippet', 'كود', 'كتلة كود', 'شيفرة'],
  slash: true,
  isActive: (editor) => editor.isActive('codeBlock'),
  isEnabled: (editor) => editor.can().toggleCodeBlock(),
  run: (context) => {
    chainWithRange(context).toggleCodeBlock().run();
  }
};

const bold: WritingCommand = {
  id: 'bold',
  label: { en: 'Bold', ar: 'عريض' },
  category: 'text',
  toolbarGroup: 'inline',
  icon: 'bold',
  aliases: ['bold', 'strong', 'heavy', 'عريض', 'غامق'],
  shortcut: 'Ctrl+B',
  slash: true,
  selection: true,
  hybrid: true,
  isActive: (editor) => editor.isActive('bold'),
  isEnabled: (editor) => editor.can().toggleBold(),
  run: (context) => {
    chainWithRange(context).toggleBold().run();
  }
};

const italic: WritingCommand = {
  id: 'italic',
  label: { en: 'Italic', ar: 'مائل' },
  category: 'text',
  toolbarGroup: 'inline',
  icon: 'italic',
  aliases: ['italic', 'emphasis', 'em', 'مائل', 'مائل نص'],
  shortcut: 'Ctrl+I',
  slash: true,
  selection: true,
  hybrid: true,
  isActive: (editor) => editor.isActive('italic'),
  isEnabled: (editor) => editor.can().toggleItalic(),
  run: (context) => {
    chainWithRange(context).toggleItalic().run();
  }
};

const underline: WritingCommand = {
  id: 'underline',
  label: { en: 'Underline', ar: 'تحته خط' },
  category: 'text',
  toolbarGroup: 'inline',
  icon: 'text',
  aliases: ['underline', 'under line', 'تحته خط', 'خط تحت', 'تسطير'],
  shortcut: 'Ctrl+U',
  slash: true,
  selection: true,
  isActive: (editor) => editor.isActive('underline'),
  isEnabled: (editor) => editor.can().toggleUnderline(),
  run: (context) => {
    chainWithRange(context).toggleUnderline().run();
  }
};

const strike: WritingCommand = {
  id: 'strike',
  label: { en: 'Strikethrough', ar: 'يتوسطه خط' },
  category: 'text',
  toolbarGroup: 'inline',
  icon: 'strikethrough',
  aliases: ['strike', 'strikethrough', 'cross out', 'يتوسطه خط', 'مشطوب', 'شطب'],
  slash: true,
  selection: true,
  isActive: (editor) => editor.isActive('strike'),
  isEnabled: (editor) => editor.can().toggleStrike(),
  run: (context) => {
    chainWithRange(context).toggleStrike().run();
  }
};

const inlineCode: WritingCommand = {
  id: 'inlineCode',
  label: { en: 'Inline code', ar: 'كود مضمّن' },
  category: 'code',
  toolbarGroup: 'inline',
  icon: 'code',
  aliases: ['code', 'inline code', 'monospace', 'كود', 'كود مضمّن', 'شيفرة'],
  slash: true,
  selection: true,
  isActive: (editor) => editor.isActive('code'),
  isEnabled: (editor) => editor.can().toggleCode(),
  run: (context) => {
    chainWithRange(context).toggleCode().run();
  }
};

const bulletList: WritingCommand = {
  id: 'bulletList',
  label: { en: 'Bulleted list', ar: 'قائمة نقطية' },
  description: { en: 'A list with dots', ar: 'قائمة بنقاط' },
  category: 'lists',
  toolbarGroup: 'lists',
  icon: 'list',
  aliases: ['bullet', 'bulleted', 'unordered list', 'list', 'قائمة', 'قائمة نقطية', 'نقاط'],
  slash: true,
  hybrid: true,
  isActive: (editor) => editor.isActive('bulletList'),
  isEnabled: (editor) => editor.can().toggleBulletList(),
  run: (context) => {
    chainWithRange(context).toggleBulletList().run();
  }
};

const orderedList: WritingCommand = {
  id: 'orderedList',
  label: { en: 'Numbered list', ar: 'قائمة مرقّمة' },
  description: { en: 'A list with numbers', ar: 'قائمة بأرقام' },
  category: 'lists',
  toolbarGroup: 'lists',
  icon: 'list-ordered',
  aliases: ['number', 'numbered', 'ordered list', 'list', 'قائمة', 'قائمة مرقمة', 'أرقام'],
  slash: true,
  isActive: (editor) => editor.isActive('orderedList'),
  isEnabled: (editor) => editor.can().toggleOrderedList(),
  run: (context) => {
    chainWithRange(context).toggleOrderedList().run();
  }
};

const taskList: WritingCommand = {
  id: 'taskList',
  label: { en: 'Task list', ar: 'قائمة مهام' },
  description: { en: 'A checklist of to-dos', ar: 'قائمة مهام قابلة للتحديد' },
  category: 'lists',
  toolbarGroup: 'lists',
  icon: 'check-square',
  aliases: ['task', 'todo', 'checklist', 'checkbox', 'مهام', 'قائمة مهام', 'مهمة'],
  slash: true,
  isActive: (editor) => editor.isActive('taskList'),
  isEnabled: (editor) => editor.can().toggleTaskList(),
  run: (context) => {
    chainWithRange(context).toggleTaskList().run();
  }
};

const link: WritingCommand = {
  id: 'link',
  label: { en: 'Link', ar: 'رابط' },
  description: { en: 'Link the selected text to a URL', ar: 'اربط النص المحدد بعنوان' },
  category: 'text',
  toolbarGroup: 'insert',
  icon: 'link',
  aliases: ['link', 'url', 'web', 'رابط', 'وصلة'],
  shortcut: 'Ctrl+K',
  slash: true,
  selection: true,
  hybrid: true,
  isActive: (editor) => editor.isActive('link'),
  isEnabled: (editor) => !editor.isActive('codeBlock'),
  run: (context) => {
    clearRange(context);
    context.promptLink();
  }
};

const wikiLink: WritingCommand = {
  id: 'wikiLink',
  label: { en: 'Wiki-link', ar: 'رابط صفحة' },
  description: { en: 'Link to another note with [[double brackets]]', ar: 'اربط بملاحظة أخرى عبر [[قوسين]]' },
  category: 'journal',
  toolbarGroup: 'insert',
  icon: 'tag',
  aliases: ['wiki', 'wiki link', 'internal link', 'note link', 'backlink', 'رابط صفحة', 'رابط داخلي', 'ملاحظة'],
  slash: true,
  isActive: (editor) => editor.isActive('wikiLink'),
  isEnabled: (editor) => !editor.isActive('codeBlock'),
  run: (context) => {
    clearRange(context);
    context.promptWikiLink();
  }
};

const image: WritingCommand = {
  id: 'image',
  label: { en: 'Image', ar: 'صورة' },
  description: { en: 'Upload an image or file attachment', ar: 'ارفع صورة أو مرفقًا' },
  category: 'media',
  toolbarGroup: 'insert',
  icon: 'image',
  aliases: ['image', 'picture', 'photo', 'media', 'صورة', 'صوره', 'وسائط'],
  slash: true,
  hybrid: true,
  isEnabled: (editor) => !editor.isActive('codeBlock'),
  run: (context) => {
    clearRange(context);
    context.openFilePicker();
  }
};

const attachment: WritingCommand = {
  id: 'attachment',
  label: { en: 'Attachment', ar: 'مرفق' },
  description: { en: 'Attach a PDF, text or Markdown file', ar: 'أرفق ملف PDF أو نصًا أو Markdown' },
  category: 'media',
  toolbarGroup: 'insert',
  icon: 'download',
  aliases: ['attachment', 'file', 'pdf', 'upload', 'مرفق', 'ملف', 'تحميل'],
  slash: true,
  isEnabled: (editor) => !editor.isActive('codeBlock'),
  run: (context) => {
    clearRange(context);
    context.openFilePicker();
  }
};

const imageUrl: WritingCommand = {
  id: 'imageUrl',
  label: { en: 'Image from URL', ar: 'صورة من رابط' },
  description: { en: 'Insert a remote image URL', ar: 'أدرج رابط صورة بعيد' },
  category: 'media',
  toolbarGroup: 'insert',
  icon: 'link',
  aliases: ['image url', 'remote image', 'url image', 'صورة من رابط', 'رابط صورة'],
  slash: true,
  run: (context) => {
    clearRange(context);
    context.promptImageUrl();
  }
};

const table: WritingCommand = {
  id: 'table',
  label: { en: 'Table', ar: 'جدول' },
  description: { en: 'Insert a three-column table', ar: 'أدرج جدولًا بثلاثة أعمدة' },
  category: 'structure',
  toolbarGroup: 'insert',
  icon: 'table',
  aliases: ['table', 'grid', 'columns', 'جدول', 'أعمدة'],
  slash: true,
  isEnabled: (editor) => editor.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  run: (context) => {
    chainWithRange(context).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }
};

const divider: WritingCommand = {
  id: 'divider',
  label: { en: 'Divider', ar: 'فاصل' },
  description: { en: 'A horizontal rule', ar: 'خط فاصل أفقي' },
  category: 'structure',
  toolbarGroup: 'insert',
  icon: 'minus',
  aliases: ['divider', 'separator', 'rule', 'line', 'فاصل', 'خط'],
  slash: true,
  isEnabled: (editor) => editor.can().setHorizontalRule(),
  run: (context) => {
    chainWithRange(context).setHorizontalRule().run();
  }
};

const alignLeft: WritingCommand = {
  id: 'alignLeft',
  label: { en: 'Align left', ar: 'محاذاة لليسار' },
  category: 'structure',
  toolbarGroup: 'align',
  slash: true,
  icon: 'align-left',
  aliases: ['left', 'align left', 'يسار'],
  isActive: (editor) => editor.isActive({ textAlign: 'left' }),
  isEnabled: (editor) => editor.can().setTextAlign('left'),
  run: (context) => {
    chainWithRange(context).setTextAlign('left').run();
  }
};

const alignCenter: WritingCommand = {
  id: 'alignCenter',
  label: { en: 'Align center', ar: 'توسيط' },
  category: 'structure',
  toolbarGroup: 'align',
  slash: true,
  icon: 'align-center',
  aliases: ['center', 'middle', 'align center', 'توسيط', 'وسط'],
  isActive: (editor) => editor.isActive({ textAlign: 'center' }),
  isEnabled: (editor) => editor.can().setTextAlign('center'),
  run: (context) => {
    chainWithRange(context).setTextAlign('center').run();
  }
};

const alignRight: WritingCommand = {
  id: 'alignRight',
  label: { en: 'Align right', ar: 'محاذاة لليمين' },
  category: 'structure',
  toolbarGroup: 'align',
  slash: true,
  icon: 'align-right',
  aliases: ['right', 'align right', 'يمين'],
  isActive: (editor) => editor.isActive({ textAlign: 'right' }),
  isEnabled: (editor) => editor.can().setTextAlign('right'),
  run: (context) => {
    chainWithRange(context).setTextAlign('right').run();
  }
};

const undo: WritingCommand = {
  id: 'undo',
  label: { en: 'Undo', ar: 'تراجع' },
  category: 'text',
  toolbarGroup: 'history',
  icon: 'undo',
  aliases: ['undo', 'back', 'تراجع', 'رجوع'],
  shortcut: 'Ctrl+Z',
  isEnabled: (editor) => editor.can().undo(),
  run: (context) => {
    context.editor.chain().focus().undo().run();
  }
};

const redo: WritingCommand = {
  id: 'redo',
  label: { en: 'Redo', ar: 'إعادة' },
  category: 'text',
  toolbarGroup: 'history',
  icon: 'redo',
  aliases: ['redo', 'forward', 'إعادة', 'تقدم'],
  shortcut: 'Ctrl+Shift+Z',
  isEnabled: (editor) => editor.can().redo(),
  run: (context) => {
    context.editor.chain().focus().redo().run();
  }
};

export const WRITING_COMMANDS: readonly WritingCommand[] = [
  paragraph,
  headingCommand(1),
  headingCommand(2),
  headingCommand(3),
  quote,
  codeBlock,
  bold,
  italic,
  underline,
  strike,
  inlineCode,
  bulletList,
  orderedList,
  taskList,
  link,
  wikiLink,
  image,
  attachment,
  imageUrl,
  table,
  divider,
  alignLeft,
  alignCenter,
  alignRight,
  undo,
  redo
];

const byId = new Map(WRITING_COMMANDS.map((command) => [command.id, command]));

export function writingCommand(id: string): WritingCommand | undefined {
  return byId.get(id);
}

export const SLASH_COMMANDS = WRITING_COMMANDS.filter((command) => command.slash);
export const SELECTION_COMMANDS = WRITING_COMMANDS.filter((command) => command.selection);
export const HYBRID_COMMANDS = WRITING_COMMANDS.filter((command) => command.hybrid);

export const SLASH_CATEGORY_ORDER: WritingCommandCategory[] = ['text', 'lists', 'media', 'structure', 'code', 'journal'];

export const SLASH_CATEGORY_LABELS: Record<WritingCommandCategory, Bi> = {
  text: { en: 'Text', ar: 'نص' },
  lists: { en: 'Lists', ar: 'قوائم' },
  media: { en: 'Media', ar: 'وسائط' },
  structure: { en: 'Structure', ar: 'بنية' },
  code: { en: 'Code', ar: 'كود' },
  journal: { en: 'Journal', ar: 'اليوميات' }
};

export const BLOCK_MENU_IDS = ['paragraph', 'heading1', 'heading2', 'heading3', 'quote', 'codeBlock'];
export const LIST_MENU_IDS = ['bulletList', 'orderedList', 'taskList'];
export const INSERT_MENU_IDS = ['link', 'wikiLink', 'image', 'attachment', 'imageUrl', 'table', 'divider'];
export const ALIGN_MENU_IDS = ['alignLeft', 'alignCenter', 'alignRight'];
export const INLINE_MENU_IDS = ['bold', 'italic', 'underline', 'strike', 'inlineCode'];

function deaccent(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064b-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

export function normalizeWritingQuery(value: string): string {
  return deaccent(value.trim()).replace(/\s+/g, ' ');
}

export interface WritingSearchResult {
  command: WritingCommand;
  score: number;
}

/** Stable, prefix-first search across labels and bilingual aliases. */
export function searchWritingCommands(query: string, commands: readonly WritingCommand[] = SLASH_COMMANDS): WritingCommand[] {
  const normalized = normalizeWritingQuery(query);
  if (!normalized) return [...commands];
  const scored: WritingSearchResult[] = [];
  for (const command of commands) {
    const haystack = [command.label.en, command.label.ar, ...command.aliases].map(normalizeWritingQuery);
    let score = 0;
    for (const value of haystack) {
      if (value === normalized) score = Math.max(score, 100);
      else if (value.startsWith(normalized)) score = Math.max(score, 70);
      else if (value.split(' ').some((word) => word.startsWith(normalized))) score = Math.max(score, 55);
      else if (value.includes(normalized)) score = Math.max(score, 30);
    }
    if (score > 0) scored.push({ command, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((item) => item.command);
}

export function slashCommandsByCategory(commands: readonly WritingCommand[] = SLASH_COMMANDS) {
  return SLASH_CATEGORY_ORDER.map((category) => ({
    category,
    label: SLASH_CATEGORY_LABELS[category],
    commands: commands.filter((command) => command.category === category)
  })).filter((group) => group.commands.length > 0);
}

/** The order the slash menu paints, so keyboard selection and visuals agree. */
export function orderSlashCommands(commands: readonly WritingCommand[] = SLASH_COMMANDS): WritingCommand[] {
  return slashCommandsByCategory(commands).flatMap((group) => group.commands);
}

export function nextCommandIndex(index: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  return ((index + delta) % count + count) % count;
}
