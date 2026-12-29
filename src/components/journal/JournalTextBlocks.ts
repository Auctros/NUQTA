import Paragraph from '@tiptap/extension-paragraph';
import Heading from '@tiptap/extension-heading';

const ALIGN_MARKER = /<!--\s*nq-align:(left|center|right|justify)\s*-->/i;

function markerAlignment(tokens: any[] | undefined): string | null {
  for (const token of tokens ?? []) {
    const match = ALIGN_MARKER.exec(String(token?.raw ?? token?.text ?? ''));
    if (match) return match[1];
  }
  return null;
}

function tokenText(token: any, key: 'raw' | 'text'): string {
  return token?.[key] == null ? '' : String(token[key]);
}

function withoutMarker(tokens: any[] | undefined): any[] {
  const source = tokens ?? [];
  let found = false;
  const cleaned = source
    .map((token) => {
      const raw = tokenText(token, 'raw');
      const value = tokenText(token, 'text');
      if (!ALIGN_MARKER.test(raw) && !ALIGN_MARKER.test(value)) return token;
      found = true;
      return { ...token, raw: raw.replace(ALIGN_MARKER, ''), text: value.replace(ALIGN_MARKER, '') };
    })
    .filter((token) => tokenText(token, 'raw').length > 0 || tokenText(token, 'text').length > 0);
  if (!found || cleaned.length === 0) return cleaned;
  const last = cleaned[cleaned.length - 1];
  if (last?.type !== 'text') return cleaned;
  const value = tokenText(last, 'text').replace(/\s+$/, '');
  if (!value) return cleaned.slice(0, -1);
  return [...cleaned.slice(0, -1), { ...last, text: value, raw: tokenText(last, 'raw').replace(/\s+$/, '') }];
}

function alignment(node: any): string | null {
  const value = node?.attrs?.textAlign;
  return typeof value === 'string' && value !== 'left' && ALIGN_MARKER.test(`<!-- nq-align:${value} -->`) ? value : null;
}

/**
 * Markdown has no alignment syntax. An invisible HTML comment keeps the block's
 * Markdown (including inline marks) intact and lets the parser restore the
 * alignment; the comment is omitted by renderers.
 */
export const JournalParagraph = Paragraph.extend({
  parseMarkdown(token: any, helpers: any): any {
    const tokens = withoutMarker(token.tokens);
    if (tokens.length === 1 && tokens[0].type === 'image') return helpers.parseChildren([tokens[0]]);
    const align = markerAlignment(token.tokens);
    return helpers.createNode('paragraph', align ? { textAlign: align } : undefined, helpers.parseInline(tokens));
  },

  renderMarkdown(node: any, helpers: any, ctx: any) {
    if (!node.content?.length) return '';
    const base = this.parent?.(node, helpers, ctx) ?? '';
    const align = alignment(node);
    return align && base ? `${base} <!-- nq-align:${align} -->` : base;
  }
});

export const JournalHeading = Heading.extend({
  parseMarkdown(token: any, helpers: any): any {
    const level = Math.min(6, Math.max(1, parseInt(String(token?.depth ?? token?.level ?? 1), 10) || 1));
    const align = markerAlignment(token.tokens);
    return helpers.createNode(
      'heading',
      align ? { level, textAlign: align } : { level },
      helpers.parseInline(withoutMarker(token.tokens))
    );
  },

  renderMarkdown(node: any, helpers: any, ctx: any) {
    if (!node.content?.length) return '';
    const base = this.parent?.(node, helpers, ctx) ?? '';
    const align = alignment(node);
    return align && base ? `${base} <!-- nq-align:${align} -->` : base;
  }
});
