/**
 * Journal Markdown engine.
 *
 * The document source is always plain Markdown/text. Rendering treats imported content
 * as untrusted: marked renders, DOMPurify sanitizes, and only then a DOM pass adds the
 * interactive annotations (wiki links, attachment URLs, task indexes, heading ids).
 */
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { parse as parseYaml, parseDocument, stringify as stringifyYaml } from 'yaml';
import hljs from 'highlight.js/lib/core';
import markdownLanguage from 'highlight.js/lib/languages/markdown';
import javascriptLanguage from 'highlight.js/lib/languages/javascript';
import typescriptLanguage from 'highlight.js/lib/languages/typescript';
import jsonLanguage from 'highlight.js/lib/languages/json';
import bashLanguage from 'highlight.js/lib/languages/bash';
import pythonLanguage from 'highlight.js/lib/languages/python';
import cssLanguage from 'highlight.js/lib/languages/css';
import xmlLanguage from 'highlight.js/lib/languages/xml';
import sqlLanguage from 'highlight.js/lib/languages/sql';
import yamlLanguage from 'highlight.js/lib/languages/yaml';

registerLanguage('markdown', markdownLanguage);
registerLanguage('javascript', javascriptLanguage);
registerLanguage('typescript', typescriptLanguage);
registerLanguage('json', jsonLanguage);
registerLanguage('bash', bashLanguage);
registerLanguage('python', pythonLanguage);
registerLanguage('css', cssLanguage);
registerLanguage('xml', xmlLanguage);
registerLanguage('sql', sqlLanguage);
registerLanguage('yaml', yamlLanguage);

function registerLanguage(name: string, language: Parameters<typeof hljs.registerLanguage>[1]): void {
  if (!hljs.getLanguage(name)) hljs.registerLanguage(name, language);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------------ frontmatter */

export interface JournalFrontmatterSplit {
  /** Parsed YAML object; empty when absent or invalid. */
  data: Record<string, unknown>;
  /** The YAML text between delimiters (without the delimiters). */
  raw: string;
  /** Markdown body after the frontmatter block. */
  body: string;
  present: boolean;
  error: string | null;
}

const FRONTMATTER_RE = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export function parseFrontmatter(source: string): JournalFrontmatterSplit {
  const match = FRONTMATTER_RE.exec(source);
  if (!match) {
    const withoutBom = source.startsWith('\uFEFF') ? source.slice(1) : source;
    return { data: {}, raw: '', body: withoutBom, present: false, error: null };
  }
  const raw = match[1];
  const body = source.slice(match[0].length);
  try {
    const parsed = parseYaml(raw);
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    return { data, raw, body, present: true, error: null };
  } catch (error) {
    return {
      data: {},
      raw,
      body,
      present: true,
      error: error instanceof Error ? error.message : 'Invalid YAML frontmatter'
    };
  }
}

export function stringifyFrontmatter(data: Record<string, unknown>): string {
  if (Object.keys(data).length === 0) return '';
  const text = stringifyYaml(data);
  const normalized = text.endsWith('\n') ? text : `${text}\n`;
  return `---\n${normalized}---\n`;
}

/**
 * Update one frontmatter field while preserving unknown fields and the document body.
 * Returns the original source untouched when an existing frontmatter block is malformed,
 * so editing a property can never silently destroy the raw YAML.
 */
export function setFrontmatterField(source: string, key: string, value: unknown): string {
  const match = FRONTMATTER_RE.exec(source);
  if (!match) {
    if (value === undefined || value === null || value === '') return source;
    const block = stringifyFrontmatter({ [key]: value });
    return `${block}${source}`;
  }
  const raw = match[1];
  const rest = source.slice(match[0].length);
  let doc;
  try {
    doc = parseDocument(raw);
    parseYaml(raw);
  } catch {
    return source;
  }
  if (doc.errors && doc.errors.length > 0) return source;
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    doc.delete(key);
  } else {
    doc.set(key, value);
  }
  const nextYaml = doc.toString();
  if (!nextYaml.trim()) return rest;
  const normalized = nextYaml.endsWith('\n') ? nextYaml : `${nextYaml}\n`;
  return `---\n${normalized}---\n${rest}`;
}

/** Remove the frontmatter block entirely (used by "convert frontmatter"? kept for tests/tools). */
export function stripFrontmatter(source: string): string {
  const match = FRONTMATTER_RE.exec(source);
  return match ? source.slice(match[0].length) : source;
}

/* ------------------------------------------------------------- text scanning */

interface TextSegment {
  text: string;
  code: boolean;
}

/**
 * Split Markdown into prose and code segments. Fenced blocks, inline code spans and
 * indented code blocks are marked as code so tag/wiki/task scans never touch them.
 */
export function splitMarkdownSegments(source: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const lines = source.split(/(?<=\n)/);
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let buffer = '';
  let bufferCode = false;
  const flush = () => {
    if (!buffer) return;
    segments.push({ text: buffer, code: bufferCode });
    buffer = '';
  };
  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!inFence && fence) {
      flush();
      inFence = true;
      fenceChar = fence[1][0];
      fenceLen = fence[1].length;
      segments.push({ text: line, code: true });
      bufferCode = true;
      continue;
    }
    if (inFence) {
      segments.push({ text: line, code: true });
      const closing = new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}[ \\t]*\\r?\\n?$`);
      if (closing.test(line)) {
        inFence = false;
        bufferCode = false;
      }
      continue;
    }
    bufferCode = false;
    if (/^(?: {4}|\t)/.test(line) && line.trim().length > 0) {
      flush();
      segments.push({ text: line, code: true });
      continue;
    }
    // Inline code spans: emit prose and code runs separately.
    let rest = line;
    while (rest.length > 0) {
      const idx = rest.indexOf('`');
      if (idx < 0) {
        buffer += rest;
        break;
      }
      // A line made only of list/quote prefix before backticks is still prose.
      let ticks = 0;
      while (rest[idx + ticks] === '`') ticks += 1;
      const run = '`'.repeat(ticks);
      const close = rest.indexOf(run, idx + ticks);
      if (close < 0) {
        buffer += rest;
        break;
      }
      buffer += rest.slice(0, idx);
      flush();
      segments.push({ text: rest.slice(idx, close + ticks), code: true });
      rest = rest.slice(close + ticks);
    }
  }
  flush();
  return segments;
}

/** Apply a transform to prose segments only. */
export function transformProse(source: string, fn: (text: string) => string): string {
  return splitMarkdownSegments(source)
    .map((segment) => (segment.code ? segment.text : fn(segment.text)))
    .join('');
}

const TAG_RE = /(^|[\s([{>،,;:])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;

export function extractInlineTags(body: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const segment of splitMarkdownSegments(body)) {
    if (segment.code) continue;
    // Strip heading markers at line start so "# Title" never reads as a tag.
    const text = segment.text.replace(/^ {0,3}#{1,6}[ \t]+/gm, '');
    let match: RegExpExecArray | null;
    TAG_RE.lastIndex = 0;
    while ((match = TAG_RE.exec(text)) !== null) {
      const raw = match[2].replace(/\/+$/, '');
      if (!raw) continue;
      if (/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(raw)) continue;
      if (/^[0-9]+$/.test(raw)) continue;
      const tag = raw.toLowerCase();
      if (tag.length > 64 || seen.has(tag)) continue;
      seen.add(tag);
      found.push(tag);
    }
  }
  return found;
}

export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').toLowerCase();
}

export function normalizeFrontmatterTags(value: unknown): string[] {
  const list: string[] = [];
  const push = (item: unknown) => {
    if (typeof item !== 'string') return;
    for (const piece of item.split(/[,\s]+/)) {
      const tag = normalizeTag(piece);
      if (tag && !list.includes(tag)) list.push(tag);
    }
  };
  if (Array.isArray(value)) value.forEach(push);
  else push(value);
  return list;
}

export function normalizeAliases(value: unknown): string[] {
  const list: string[] = [];
  const push = (item: unknown) => {
    if (typeof item !== 'string') return;
    const alias = item.trim();
    if (alias && !list.includes(alias)) list.push(alias);
  };
  if (Array.isArray(value)) value.forEach(push);
  else push(value);
  return list;
}

/* ------------------------------------------------------------------ wiki links */

export interface WikiLinkMatch {
  raw: string;
  target: string;
  /** Target without a `#heading` suffix. */
  page: string;
  heading: string | null;
  display: string;
  start: number;
  end: number;
}

const WIKI_RE = /\[\[([^\[\]\n]+)\]\]/g;

export function parseWikiLinkInner(inner: string): { page: string; heading: string | null; display: string; target: string } | null {
  const pipe = inner.indexOf('|');
  const targetRaw = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
  if (!targetRaw) return null;
  const hash = targetRaw.indexOf('#');
  const page = (hash >= 0 ? targetRaw.slice(0, hash) : targetRaw).trim();
  const heading = hash >= 0 ? targetRaw.slice(hash + 1).trim() || null : null;
  if (!page) return null;
  const display = (pipe >= 0 ? inner.slice(pipe + 1) : targetRaw).trim() || targetRaw;
  return { page, heading, display, target: targetRaw };
}

export function extractWikiLinks(body: string): WikiLinkMatch[] {
  const links: WikiLinkMatch[] = [];
  let offset = 0;
  for (const segment of splitMarkdownSegments(body)) {
    if (!segment.code) {
      WIKI_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = WIKI_RE.exec(segment.text)) !== null) {
        const parsed = parseWikiLinkInner(match[1]);
        if (!parsed) continue;
        links.push({
          raw: match[0],
          target: parsed.target,
          page: parsed.page,
          heading: parsed.heading,
          display: parsed.display,
          start: offset + match.index,
          end: offset + match.index + match[0].length
        });
      }
    }
    offset += segment.text.length;
  }
  return links;
}

/** Hex-encode a target for a URL-safe internal scheme marked will not rewrite. */
function encodeWikiTarget(target: string): string {
  const bytes = new TextEncoder().encode(target);
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function decodeWikiTarget(hex: string): string {
  if (!hex || hex.length % 2 !== 0) return '';
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  try {
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

export function WIKI_HREF_PREFIX(): string {
  return 'nuqta-wikilink:';
}

function escapeMarkdownLinkLabel(label: string): string {
  return label.replace(/([\\\[\]])/g, '\\$1');
}

const PROSE_WIKI_RE = /\[\[([^\[\]\n]+)\]\]/g;

/** Replace wiki links with internal Markdown links outside code segments. */
export function wikiLinksToMarkdown(source: string): string {
  return transformProse(source, (text) =>
    text.replace(PROSE_WIKI_RE, (raw, inner: string) => {
      const parsed = parseWikiLinkInner(inner);
      if (!parsed) return raw;
      const href = `${WIKI_HREF_PREFIX()}${encodeWikiTarget(parsed.target)}`;
      return `[${escapeMarkdownLinkLabel(parsed.display)}](${href})`;
    })
  );
}

/**
 * Rewrite wiki links that resolve to `oldNames` so they point at `newTitle`.
 * `resolver` receives each link's target; return true when it names the renamed doc.
 */
export function rewriteWikiLinks(
  source: string,
  resolver: (link: WikiLinkMatch) => boolean,
  newTitle: string
): { content: string; changed: boolean } {
  let offset = 0;
  let changed = false;
  const out: string[] = [];
  for (const segment of splitMarkdownSegments(source)) {
    if (segment.code) {
      out.push(segment.text);
    } else {
      const next = segment.text.replace(PROSE_WIKI_RE, (raw, inner: string, index: number) => {
        const parsed = parseWikiLinkInner(inner);
        if (!parsed) return raw;
        const complete = parseWikiLinkInner(inner)!;
        const match: WikiLinkMatch = {
          raw,
          target: complete.target,
          page: complete.page,
          heading: complete.heading,
          display: complete.display,
          start: offset + index,
          end: offset + index + raw.length
        };
        if (!resolver(match)) return raw;
        changed = true;
        const pipe = inner.indexOf('|');
        // Keep the explicit display text; otherwise show the new page name (plus heading).
        const headingSuffix = complete.heading ? `#${complete.heading}` : '';
        if (pipe >= 0) {
          const display = inner.slice(pipe + 1);
          return `[[${newTitle}${headingSuffix}|${display}]]`;
        }
        return `[[${newTitle}${headingSuffix}]]`;
      });
      out.push(next);
    }
    offset += segment.text.length;
  }
  return { content: out.join(''), changed };
}

/** Rewrite a specific raw wiki link occurrence (used by a "convert to plain" action). */
export function replaceWikiLinkDisplay(source: string, target: string, display: string): { content: string; changed: boolean } {
  return rewriteWikiLinks(
    source,
    (link) => link.page === target,
    display
  );
}

/* -------------------------------------------------------------------- tasks */

/** Find nth GFM task marker in source. Returns content offsets for the checkbox char. */
export function toggleTaskAtIndex(source: string, index: number): { content: string; checked: boolean } | null {
  const lines = source.split(/(?<=\n)/);
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let seen = 0;
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!inFence && fence) {
      inFence = true;
      fenceChar = fence[1][0];
      fenceLen = fence[1].length;
      offset += line.length;
      continue;
    }
    if (inFence) {
      if (new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}[ \\t]*\\r?\\n?$`).test(line)) inFence = false;
      offset += line.length;
      continue;
    }
    const task = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(line);
    if (task) {
      if (seen === index) {
        const charIndex = offset + task[1].length;
        const next = task[2] === ' ' ? 'x' : ' ';
        return {
          content: `${source.slice(0, charIndex)}${next}${source.slice(charIndex + 1)}`,
          checked: next === 'x'
        };
      }
      seen += 1;
    }
    offset += line.length;
  }
  return null;
}

/* ------------------------------------------------------------------ rendering */

export interface JournalOutlineItem {
  id: string;
  level: number;
  text: string;
}

/**
 * Replace only the Markdown body while keeping the original frontmatter block,
 * its delimiter style and any BOM byte-for-byte. Used by the WYSIWYG editor,
 * which edits the body and must never rewrite YAML it did not understand.
 */
export function replaceMarkdownBody(source: string, body: string): string {
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = bom ? source.slice(1) : source;
  const split = parseFrontmatter(text);
  if (!split.present) return `${bom}${body}`;
  const prefix = text.slice(0, text.length - split.body.length);
  const gap = split.body.startsWith('\n') ? '\n' : '';
  return `${bom}${prefix}${gap}${body}`;
}

export interface RenderJournalOptions {
  resolveAssetUrl?: (id: string) => string | null;
  resolveWikiLink?: (page: string) => { status: 'resolved' | 'missing' | 'ambiguous'; id: string | null; title: string };
  /** Prefix for generated heading ids so split panes never collide. */
  idPrefix?: string;
}

export interface RenderJournalResult {
  html: string;
  outline: JournalOutlineItem[];
  taskCount: number;
}

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'button', 'caption', 'code', 'col', 'colgroup', 'dd',
  'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q',
  's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'section', 'article', 'label'
];

const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'class', 'id', 'colspan', 'rowspan', 'align', 'start', 'type',
  'checked', 'disabled', 'target', 'rel', 'loading', 'decoding', 'open', 'width', 'height',
  'data-wikilink', 'data-wikilink-status', 'data-task-index', 'data-asset-id', 'data-external-src'
];

const ALLOWED_URI = /^(?:(?:(?:f|ht)tps?|mailto|tel|nuqta-asset|nuqta-wikilink):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

function applyAlignmentMarkers(html: string): string {
  return html.replace(/<(p|h[1-6])([^>]*)>([\s\S]*?)<\/\1>/g, (match, tag, attrs, inner) => {
    const marker = /<!--\s*nq-align:(left|center|right|justify)\s*-->/i.exec(inner);
    if (!marker) return match;
    const clean = inner.replace(/\s*<!--\s*nq-align:(?:left|center|right|justify)\s*-->\s*/gi, '').trimEnd();
    return `<${tag}${attrs} align="${marker[1]}">${clean}</${tag}>`;
  });
}

function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_ATTR: ['style', 'srcset', 'formaction'],
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    ADD_DATA_URI_TAGS: ['img'],
    KEEP_CONTENT: true
  }) as unknown as string;
}

export function highlightCode(code: string, language?: string | null): string {
  const lang = (language || '').trim().toLowerCase();
  if (lang && hljs.getLanguage(lang)) {
    try {
      return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch {
      return escapeHtml(code);
    }
  }
  return escapeHtml(code);
}

/** Highlight Markdown source for the Source-mode overlay. */
export function highlightMarkdownSource(source: string): string {
  const lang = hljs.getLanguage('markdown') ? 'markdown' : '';
  if (!lang) return escapeHtml(source);
  try {
    return hljs.highlight(source, { language: 'markdown', ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(source);
  }
}

function textOf(node: Node): string {
  return (node.textContent || '').replace(/\s+/g, ' ').trim();
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
}

export function renderJournalMarkdown(
  source: string,
  options: RenderJournalOptions = {}
): RenderJournalResult {
  const parsed = parseFrontmatter(source);
  let body = parsed.body;
  // Strip a single leading H1 from display? No: the editor shows the title separately but
  // keeping the source intact in Reading/Live Preview is more truthful. Titles stay in doc.
  body = wikiLinksToMarkdown(body);

  let rawHtml: string;
  try {
    rawHtml = marked.parse(body, { gfm: true, async: false, breaks: false }) as string;
  } catch {
    rawHtml = `<p>${escapeHtml(body)}</p>`;
  }
  const clean = sanitizeHtml(applyAlignmentMarkers(rawHtml));

  if (typeof document === 'undefined') {
    return { html: clean, outline: [], taskCount: 0 };
  }

  const template = document.createElement('template');
  template.innerHTML = clean;
  const root = template.content;
  const outline: JournalOutlineItem[] = [];

  // Headings: deterministic ids + outline in document order.
  const headings = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  headings.forEach((heading, index) => {
    const text = textOf(heading);
    const level = Number(heading.tagName.slice(1));
    const id = `${options.idPrefix || 'jh'}-${index}-${slugifyHeading(text) || 'section'}`;
    heading.setAttribute('id', id);
    outline.push({ id, level, text });
  });

  // Code blocks: syntax highlighting after sanitization; hljs escapes its input.
  root.querySelectorAll('pre > code').forEach((codeEl) => {
    const codeNode = codeEl as HTMLElement;
    const className = codeNode.getAttribute('class') || '';
    const langMatch = /language-([\w+#.-]+)/.exec(className);
    const text = codeNode.textContent || '';
    codeNode.innerHTML = highlightCode(text, langMatch?.[1]);
    if (langMatch?.[1]) codeNode.classList.add(`language-${langMatch[1].toLowerCase()}`);
    codeNode.parentElement?.classList.add('j-code-block');
  });

  // Links: wiki links, attachments, external links.
  root.querySelectorAll('a').forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    if (href.startsWith(WIKI_HREF_PREFIX())) {
      const target = decodeWikiTarget(href.slice(WIKI_HREF_PREFIX().length));
      const info = options.resolveWikiLink
        ? options.resolveWikiLink(target)
        : { status: 'missing' as const, id: null, title: target };
      anchor.setAttribute('href', '#');
      anchor.setAttribute('data-wikilink', target);
      anchor.setAttribute('data-wikilink-status', info.status);
      anchor.setAttribute('role', 'link');
      anchor.classList.add('j-wikilink');
      if (info.status !== 'resolved') anchor.classList.add('j-wikilink-missing');
      if (info.status === 'resolved') anchor.setAttribute('title', info.title);
      else if (info.status === 'ambiguous') anchor.setAttribute('title', `Ambiguous link: ${target}`);
      else anchor.setAttribute('title', `Missing note: ${target}`);
      return;
    }
    if (href.startsWith('nuqta-asset://')) {
      const id = href.slice('nuqta-asset://'.length);
      anchor.setAttribute('data-asset-id', id);
      anchor.setAttribute('href', '#');
      anchor.classList.add('j-asset-link');
      return;
    }
    if (/^(https?:|mailto:|tel:)/i.test(href) || href.startsWith('//')) {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer nofollow');
      anchor.classList.add('j-external-link');
    } else if (href.startsWith('#')) {
      anchor.classList.add('j-heading-link');
    } else {
      // Relative links are inert in an imported document (would resolve to app routes).
      anchor.setAttribute('data-unresolved-link', href);
      anchor.setAttribute('href', '#');
      anchor.classList.add('j-unresolved-link');
    }
  });

  // Images: resolve internal attachments; never auto-load external images.
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    const alt = img.getAttribute('alt') || '';
    if (src.startsWith('nuqta-asset://')) {
      const id = src.slice('nuqta-asset://'.length);
      const url = options.resolveAssetUrl?.(id) ?? null;
      if (url) {
        img.setAttribute('src', url);
        img.setAttribute('data-asset-id', id);
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        img.classList.add('j-image');
      } else {
        const placeholder = document.createElement('span');
        placeholder.className = 'j-missing-asset';
        placeholder.setAttribute('data-asset-id', id);
        placeholder.textContent = `Missing attachment: ${alt || id}`;
        img.replaceWith(placeholder);
      }
      return;
    }
    if (/^(https?:)?\/\//i.test(src) || src.startsWith('data:')) {
      const external = /^https?:/i.test(src) || src.startsWith('//');
      if (external) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'j-external-image';
        button.setAttribute('data-external-src', src);
        button.textContent = alt ? `Load external image: ${alt}` : 'Load external image';
        img.replaceWith(button);
      } else {
        // Inline data images from untrusted markdown are removed entirely.
        const placeholder = document.createElement('span');
        placeholder.className = 'j-missing-asset';
        placeholder.textContent = alt ? `Blocked inline image: ${alt}` : 'Blocked inline image';
        img.replaceWith(placeholder);
      }
    }
  });

  // Task checkboxes become interactive (index matches toggleTaskAtIndex).
  let taskCount = 0;
  root.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.removeAttribute('disabled');
    input.setAttribute('data-task-index', String(taskCount));
    input.classList.add('j-task-checkbox');
    taskCount += 1;
    const li = input.closest('li');
    if (li) li.classList.add('j-task-item');
  });

  return { html: template.innerHTML, outline, taskCount };
}

/** Inject an external image on explicit user action. */
export function replaceExternalImageNode(button: HTMLElement): boolean {
  const src = button.getAttribute('data-external-src');
  if (!src || !/^(https?:)?\/\//i.test(src)) return false;
  const img = document.createElement('img');
  img.setAttribute('src', src);
  img.setAttribute('alt', '');
  img.setAttribute('loading', 'lazy');
  img.setAttribute('decoding', 'async');
  img.setAttribute('referrerpolicy', 'no-referrer');
  img.className = 'j-image';
  button.replaceWith(img);
  return true;
}

export interface SourceOutlineItem {
  /** Zero-based index among headings, matching the rendered preview's heading order. */
  index: number;
  level: number;
  text: string;
  /** Zero-based source line (useful for Source mode jumping). */
  line: number;
}

function plainHeadingText(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[*_~`]/g, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
}

/**
 * Extract ATX headings from Markdown source without parsing HTML, skipping YAML
 * frontmatter and fenced code blocks. Used for the outline while in Source mode and
 * as a fallback before the preview has rendered.
 */
export function extractSourceOutline(source: string): SourceOutlineItem[] {
  const withoutFm = parseFrontmatter(source).body;
  const lines = withoutFm.split('\n');
  const items: SourceOutlineItem[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^\s{0,3}(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (!match) continue;
    const level = match[1].length;
    const text = plainHeadingText(match[2]);
    if (!text) continue;
    items.push({ index: items.length, level, text, line: i });
  }
  return items;
}

export function excerptAround(text: string, index: number, length: number, radius = 90): string {
  const plain = text
    .replace(/^---[\s\S]*?---\s*/, '')
    .replace(/[#>*_`~\[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ');
  const approx = Math.max(0, Math.min(plain.length - 1, Math.floor((index / Math.max(1, text.length)) * plain.length)));
  const start = Math.max(0, Math.min(approx, length) - radius);
  const end = Math.min(plain.length, start + radius * 2);
  const snippet = plain.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${snippet}${end < plain.length ? '…' : ''}`;
}
