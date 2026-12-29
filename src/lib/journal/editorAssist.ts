/**
 * Pure editing helpers for the Journal editor (selection transforms, find/replace,
 * wiki-link typeahead context, text direction). Kept DOM-free so they unit test.
 */
import type { JournalTextDirection } from '../../types';

export interface SelectionRange {
  start: number;
  end: number;
}

export interface TextEditResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export function wrapSelection(
  text: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder = ''
): TextEditResult {
  const selected = text.slice(start, end);
  const inner = selected || placeholder;
  const next = `${text.slice(0, start)}${before}${inner}${after}${text.slice(end)}`;
  const selStart = start + before.length;
  return {
    text: next,
    selectionStart: selStart,
    selectionEnd: selStart + inner.length
  };
}

/** Toggle an inline wrapper: if the selection already sits inside it, unwrap it. */
export function toggleWrapSelection(
  text: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder = ''
): TextEditResult {
  if (text.slice(Math.max(0, start - before.length), start) === before && text.slice(end, end + after.length) === after) {
    const next = `${text.slice(0, start - before.length)}${text.slice(start, end)}${text.slice(end + after.length)}`;
    return { text: next, selectionStart: start - before.length, selectionEnd: end - before.length };
  }
  return wrapSelection(text, start, end, before, after, placeholder);
}

/** Prefix every line touched by the selection (lists, quotes, headings). */
export function prefixSelectedLines(
  text: string,
  start: number,
  end: number,
  prefix: string
): TextEditResult {
  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  let lineEnd = text.indexOf('\n', end);
  if (lineEnd === -1) lineEnd = text.length;
  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const stripped = lines.every((line) => line.startsWith(prefix));
  const nextLines = lines.map((line) => {
    if (stripped) return line.startsWith(prefix) ? line.slice(prefix.length) : line;
    if (line.startsWith(prefix)) return line;
    return `${prefix}${line}`;
  });
  const replacement = nextLines.join('\n');
  const next = `${text.slice(0, lineStart)}${replacement}${text.slice(lineEnd)}`;
  return {
    text: next,
    selectionStart: lineStart,
    selectionEnd: lineStart + replacement.length
  };
}

/** Insert a block on its own lines around the cursor. */
export function insertBlock(
  text: string,
  start: number,
  end: number,
  block: string
): TextEditResult {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const trail = after && !after.startsWith('\n') ? '\n' : '';
  const inserted = `${lead}${block}${trail}`;
  const cursor = start + inserted.length;
  return {
    text: `${before}${inserted}${after}`,
    selectionStart: cursor,
    selectionEnd: cursor
  };
}

export interface FindMatch {
  start: number;
  end: number;
}

export function findTextMatches(text: string, query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: FindMatch[] = [];
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    matches.push({ start: idx, end: idx + needle.length });
    from = idx + Math.max(1, needle.length);
  }
  return matches;
}

export function replaceTextRange(
  text: string,
  range: SelectionRange,
  replacement: string
): TextEditResult {
  const next = `${text.slice(0, range.start)}${replacement}${text.slice(range.end)}`;
  const cursor = range.start + replacement.length;
  return { text: next, selectionStart: cursor, selectionEnd: cursor };
}

export function replaceAllText(
  text: string,
  query: string,
  replacement: string,
  caseSensitive: boolean
): { text: string; count: number } {
  const matches = findTextMatches(text, query, caseSensitive);
  if (matches.length === 0) return { text, count: 0 };
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += text.slice(cursor, match.start) + replacement;
    cursor = match.end;
  }
  out += text.slice(cursor);
  return { text: out, count: matches.length };
}

export interface WikiTypeaheadContext {
  /** Character index where the replacement starts (after the opening `[[`). */
  replaceStart: number;
  replaceEnd: number;
  query: string;
}

/**
 * When the caret is inside an unclosed `[[…` link, report the fragment to replace.
 * Returns null inside fenced code blocks or inline code spans.
 */
export function wikiTypeaheadContext(content: string, cursor: number): WikiTypeaheadContext | null {
  if (cursor < 0 || cursor > content.length) return null;
  const lineStart = content.lastIndexOf('\n', cursor - 1) + 1;
  const before = content.slice(0, cursor);
  const open = before.lastIndexOf('[[');
  if (open === -1 || open < lineStart) return null;
  const between = before.slice(open + 2);
  if (between.includes(']]') || between.includes('\n')) return null;
  // Ignore image syntax and code spans on the same line.
  if (open > 0 && before[open - 1] === '!') return null;
  if (/`[^`]*$/.test(before.slice(lineStart))) return null;
  let fences = 0;
  for (const line of before.split('\n')) {
    if (/^\s*```/.test(line)) fences += 1;
  }
  if (fences % 2 === 1) return null;
  const query = between;
  if (query.includes('|') || query.includes('#')) return null;
  return { replaceStart: open + 2, replaceEnd: cursor, query };
}

export function completeWikiLink(
  content: string,
  context: WikiTypeaheadContext,
  page: string,
  display?: string
): TextEditResult {
  const label = display?.trim() ? `${page}|${display.trim()}` : page;
  // `context.replaceStart` sits after the already-typed opening `[[`, so only the
  // label and the closing brackets are inserted.
  const inserted = `${label}]]`;
  const next = `${content.slice(0, context.replaceStart)}${inserted}${content.slice(context.replaceEnd)}`;
  const cursor = context.replaceStart + inserted.length;
  return { text: next, selectionStart: cursor, selectionEnd: cursor };
}

const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const LTR_CHARS = /[A-Za-z\u00C0-\u024F\u0400-\u04FF]/;

/** Decide a concrete text direction for a document. */
export function resolveDocDirection(
  explicit: JournalTextDirection | undefined,
  globalPref: JournalTextDirection,
  sampleText: string
): 'rtl' | 'ltr' {
  const chosen = explicit && explicit !== 'auto' ? explicit : globalPref;
  if (chosen === 'rtl' || chosen === 'ltr') return chosen;
  const rtl = (sampleText.match(new RegExp(RTL_CHARS.source, 'g')) || []).length;
  const ltr = (sampleText.match(new RegExp(LTR_CHARS.source, 'g')) || []).length;
  return rtl > ltr ? 'rtl' : 'ltr';
}

/** Rough word count that works for both Arabic and Latin text. */
export function countWords(content: string): number {
  const plain = content
    .replace(/^---[\s\S]*?---\s*/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~\-[\]()!|]/g, ' ')
    .trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}
