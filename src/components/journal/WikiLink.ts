import { Mark, markInputRule, mergeAttributes } from '@tiptap/core';

/**
 * NUQTA wiki link: `[[Page title]]` or `[[Page title|label]]`.
 * The target lives on the mark; backlinks remain a projection of the Markdown
 * source, so there is no second index to keep in sync.
 */
export const WikiLink = Mark.create({
  name: 'wikiLink',
  inclusive: false,
  keepOnSplit: false,

  addAttributes() {
    return {
      target: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-wiki-target') || element.textContent || '',
        renderHTML: (attributes) => ({ 'data-wiki-target': attributes.target || '' })
      },
      label: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-wiki-label') || element.textContent || '',
        renderHTML: (attributes) => ({ 'data-wiki-label': attributes.label || '' })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wiki-target]' }, { tag: 'a[data-wikilink]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'j-wikilink' }), 0];
  },

  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start(src: string) {
      return src.indexOf('[[');
    },
    tokenize(src: string, _tokens: any[], lexer: any) {
      const match = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(src);
      if (!match) return undefined;
      const target = match[1].trim();
      const label = (match[2] || match[1]).trim();
      return {
        type: 'wikiLink',
        raw: match[0],
        target,
        label,
        tokens: lexer.inlineTokens(label)
      } as any;
    }
  },

  parseMarkdown(token: any, helpers: any) {
    return helpers.applyMark(
      'wikiLink',
      helpers.parseInline(token.tokens ?? [{ type: 'text', text: token.label || token.target || '' }]),
      { target: token.target ?? '', label: token.label ?? '' }
    );
  },

  renderMarkdown(node: any, helpers: any) {
    const target = String(node.attrs?.target ?? '').replace(/\s+/g, ' ').trim();
    const label = String(node.attrs?.label ?? '').replace(/\s+/g, ' ').trim();
    const content = helpers.renderChildren(node);
    if (!target) return content;
    return label && label !== target ? `[[${target}|${content}]]` : `[[${content}]]`;
  },

  addInputRules() {
    return [
      markInputRule({
        find: /\[\[([^\]|]+)\]\]$/,
        type: this.type,
        getAttributes: (match: RegExpMatchArray) => ({ target: (match[1] || '').trim(), label: (match[2] || match[1] || '').trim() })
      }),
      markInputRule({
        find: /\[\[([^\]|]+)\|([^\]]+)\]\]$/,
        type: this.type,
        getAttributes: (match: RegExpMatchArray) => ({ target: (match[1] || '').trim(), label: (match[2] || match[1] || '').trim() })
      })
    ];
  }
});
