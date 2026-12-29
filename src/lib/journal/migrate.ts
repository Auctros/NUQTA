/**
 * One-time conversion of the legacy Journal surfaces into Markdown documents.
 * Legacy records themselves stay untouched: Insights, Timeline and Archive still read
 * `JournalEntry` records, while the Writing studio gets an editable Markdown copy.
 */
import type { JournalDocument, JournalEntry } from '../../types';
import { createJournalDocument } from './model';

const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'LI', 'TR']);
const BLOCK_CHILDREN = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'UL', 'OL', 'LI', 'BLOCKQUOTE',
  'PRE', 'HR', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'
]);

function inlineMarkdown(node: Node): string {
  if (node.nodeType === 3) return node.textContent || '';
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName;
  const children = () => Array.from(el.childNodes).map(inlineMarkdown).join('');
  switch (tag) {
    case 'BR':
      return '\n';
    case 'STRONG':
    case 'B':
      return children() ? `**${children().trim()}**` : '';
    case 'EM':
    case 'I':
      return children() ? `*${children().trim()}*` : '';
    case 'U':
      return children();
    case 'S':
    case 'STRIKE':
    case 'DEL':
      return children() ? `~~${children().trim()}~~` : '';
    case 'CODE': {
      const text = el.textContent || '';
      return text ? `\`${text.replace(/`/g, '\\`')}\`` : '';
    }
    case 'A': {
      const href = el.getAttribute('href') || '';
      const label = children() || href;
      return href ? `[${label}](${href})` : label;
    }
    case 'IMG': {
      const src = el.getAttribute('src') || '';
      const alt = el.getAttribute('alt') || '';
      // Inline data URIs would bloat Markdown; legacy body images are dropped rather
      // than embedded as base64 (the original legacy key remains as a fallback copy).
      return src && !src.startsWith('data:') ? `![${alt}](${src})` : alt;
    }
    default:
      return children();
  }
}

function blockMarkdown(node: Node, indent = ''): string {
  if (node.nodeType === 3) {
    const text = (node.textContent || '').trim();
    return text ? `${indent}${text}` : '';
  }
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    const text = Array.from(el.childNodes).map(inlineMarkdown).join('').trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }
  if (tag === 'UL' || tag === 'OL') {
    const ordered = tag === 'OL';
    const items = Array.from(el.children).filter((child) => child.tagName === 'LI');
    return items
      .map((li, index) => {
        const marker = ordered ? `${index + 1}.` : '-';
        const text = Array.from(li.childNodes)
          .map((child) => (child.nodeType === 1 && (child as HTMLElement).tagName === 'UL' ? '' : inlineMarkdown(child)))
          .join('')
          .trim();
        const nested = Array.from(li.children)
          .filter((child) => child.tagName === 'UL' || child.tagName === 'OL')
          .map((child) => blockMarkdown(child, `${indent}  `))
          .filter(Boolean)
          .join('\n');
        return `${indent}${marker} ${text}${nested ? `\n${nested}` : ''}`;
      })
      .join('\n');
  }
  if (tag === 'BLOCKQUOTE') {
    const inner = Array.from(el.childNodes)
      .map((child) => blockMarkdown(child, ''))
      .filter(Boolean)
      .join('\n\n');
    return inner
      .split('\n')
      .map((line) => `${indent}> ${line}`)
      .join('\n');
  }
  if (tag === 'PRE') {
    const code = (el.textContent || '').replace(/\n$/, '');
    return `${indent}\`\`\`\n${code}\n\`\`\``;
  }
  if (tag === 'HR') return '---';
  if (tag === 'BR') return '';
  if (tag === 'TABLE') {
    const rows = Array.from(el.querySelectorAll('tr'));
    if (rows.length === 0) return '';
    const cellsOf = (row: Element) =>
      Array.from(row.children).map((cell) => Array.from(cell.childNodes).map(inlineMarkdown).join('').replace(/\|/g, '\\|').trim());
    const header = cellsOf(rows[0]);
    const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
    for (const row of rows.slice(1)) lines.push(`| ${cellsOf(row).join(' | ')} |`);
    return lines.join('\n');
  }
  if (BLOCK_TAGS.has(tag)) {
    // A block whose children are all inline (including <strong>, <a>, …) must be
    // rendered as one paragraph so inline marks survive instead of being flattened.
    const hasBlockChild = Array.from(el.children).some((child) => BLOCK_CHILDREN.has(child.tagName));
    if (!hasBlockChild) {
      const inline = Array.from(el.childNodes).map(inlineMarkdown).join('').trim();
      return inline ? `${indent}${inline}` : '';
    }
    const parts = Array.from(el.childNodes)
      .map((child) => blockMarkdown(child, indent))
      .filter((part) => part.trim().length > 0);
    return parts.join(tag === 'P' ? '\n\n' : '\n');
  }
  const inline = Array.from(el.childNodes).map(inlineMarkdown).join('').trim();
  return inline ? `${indent}${inline}` : '';
}

/** Convert legacy contentEditable HTML into clean, readable Markdown. */
export function legacyHtmlToMarkdown(html: string): string {
  if (!html || !html.trim()) return '';
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]+>/g, ' ').trim();
  try {
    const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const blocks = Array.from(parsed.body.childNodes)
      .map((node) => blockMarkdown(node, ''))
      .filter((block) => block.trim().length > 0);
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  } catch {
    return html.replace(/<[^>]+>/g, ' ').trim();
  }
}

export function journalDocumentsFromLegacyPages(
  pages: Array<{ id?: string; title?: string; body?: string; updated?: string; favorite?: boolean }>,
  existing: JournalDocument[],
  now: string
): JournalDocument[] {
  const migrated: JournalDocument[] = [];
  const seenLegacy = new Set(existing.map((doc) => doc.legacySourceId).filter(Boolean));
  let order = existing.length;
  for (const page of pages) {
    if (!page || typeof page !== 'object') continue;
    if (page.id && seenLegacy.has(`page:${page.id}`)) continue;
    const title = (page.title || 'Untitled').toString();
    const markdown = legacyHtmlToMarkdown(typeof page.body === 'string' ? page.body : '');
    const content = `# ${title}\n\n${markdown}`.trimEnd() + '\n';
    const created = typeof page.updated === 'string' && page.updated ? page.updated : now;
    const doc = createJournalDocument({
      title,
      content,
      contentType: 'markdown',
      sourceFormat: 'legacy-page',
      sortOrder: order,
      createdAt: created,
      updatedAt: created,
      legacySourceId: page.id ? `page:${page.id}` : undefined
    });
    migrated.push({ ...doc, favorite: page.favorite === true });
    order += 1;
  }
  return migrated;
}

export function journalDocumentsFromLegacyEntries(
  entries: JournalEntry[],
  existing: JournalDocument[],
  now: string
): JournalDocument[] {
  const migrated: JournalDocument[] = [];
  const seenLegacy = new Set(existing.map((doc) => doc.legacySourceId).filter(Boolean));
  let order = existing.length;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const marker = `entry:${entry.id}`;
    if (seenLegacy.has(marker)) continue;
    const date = entry.date || entry.createdAt?.slice(0, 10) || now.slice(0, 10);
    const sections: string[] = [`# ${date}`];
    if (entry.mood) sections.push(`Mood: ${'★'.repeat(Math.max(1, Math.min(5, entry.mood)))}`);
    if (entry.whatWentWell?.trim()) sections.push(`## What went well\n\n${entry.whatWentWell.trim()}`);
    if (entry.whatDrainedEnergy?.trim()) sections.push(`## What drained energy\n\n${entry.whatDrainedEnergy.trim()}`);
    if (entry.planForTomorrow?.trim()) sections.push(`## Plan for tomorrow\n\n${entry.planForTomorrow.trim()}`);
    if (entry.gratitudeList?.length) {
      sections.push(`## Gratitude\n\n${entry.gratitudeList.filter((g) => g.trim()).map((g) => `- ${g.trim()}`).join('\n')}`);
    }
    const doc = createJournalDocument({
      title: `Journal ${date}`,
      content: `${sections.join('\n\n')}\n`,
      contentType: 'markdown',
      sourceFormat: 'legacy-entry',
      sortOrder: order,
      createdAt: entry.createdAt || now,
      updatedAt: entry.createdAt || now,
      dailyDate: date,
      legacySourceId: marker
    });
    migrated.push(doc);
    order += 1;
  }
  return migrated;
}
