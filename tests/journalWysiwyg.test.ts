import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { createJournalExtensions } from '../src/components/journal/editorExtensions';
import { replaceMarkdownBody } from '../src/lib/journal/markdown';

function makeEditor(markdown: string) {
  return new Editor({
    extensions: createJournalExtensions(false),
    content: markdown,
    contentType: 'markdown'
  });
}

describe('journal WYSIWYG Markdown round-trip', () => {
  it('keeps headings, marks, lists, tasks, tables, code and quotes', () => {
    const editor = makeEditor(
      [
        '# Heading',
        '',
        'A **bold** and *italic* and ~~struck~~ paragraph.',
        '',
        '- bullet',
        '- [ ] open task',
        '- [x] done task',
        '',
        '1. first',
        '2. second',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '```js',
        'const x = 1;',
        '```',
        '',
        '> quoted'
      ].join('\n')
    );
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('# Heading');
    expect(markdown).toContain('**bold**');
    expect(markdown).toContain('*italic*');
    expect(markdown).toContain('~~struck~~');
    expect(markdown).toContain('- bullet');
    expect(markdown).toContain('- [ ] open task');
    expect(markdown).toContain('- [x] done task');
    expect(markdown).toContain('| A');
    expect(markdown).toContain('```js');
    expect(markdown).toContain('> quoted');
    expect(editor.getJSON().content?.some((node) => node.type === 'table')).toBe(true);
    editor.destroy();
  });

  it('round-trips wiki links without losing the target', () => {
    const editor = makeEditor('See [[Roadmap]] and [[Spec|the spec]].');
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('[[Roadmap]]');
    expect(markdown).toContain('[[Spec|the spec]]');
    editor.destroy();
  });

  it('round-trips image width, caption, alt and alignment', () => {
    const source = [
      'Before',
      '',
      '<figure data-type="journal-image" data-align="right">',
      '  <img src="nuqta-asset://asset-1" alt="diagram" width="240" data-asset-id="asset-1" />',
      '  <figcaption>Architecture</figcaption>',
      '</figure>',
      '',
      'After'
    ].join('\n');
    const editor = makeEditor(source);
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('data-asset-id="asset-1"');
    expect(markdown).toContain('width="240"');
    expect(markdown).toContain('data-align="right"');
    expect(markdown).toContain('<figcaption>Architecture</figcaption>');
    editor.destroy();
  });

  it('round-trips text alignment while keeping inline marks', () => {
    const editor = makeEditor(
      'Body **bold** <!-- nq-align:center -->\n\n# Aligned heading <!-- nq-align:right -->'
    );
    const markdown = editor.getMarkdown();
    expect(markdown).toContain('**bold**');
    expect(markdown).toContain('<!-- nq-align:center -->');
    expect(markdown).toContain('# Aligned heading <!-- nq-align:right -->');

    const reloaded = makeEditor(markdown);
    expect(reloaded.getJSON().content?.[0]?.attrs?.textAlign).toBe('center');
    expect(reloaded.getJSON().content?.[1]?.attrs?.textAlign).toBe('right');
    reloaded.destroy();
    editor.destroy();
  });
});

describe('replaceMarkdownBody', () => {
  it('replaces only the body and preserves frontmatter verbatim', () => {
    const source = '\uFEFF---\ntags: [one, two]\ntitle: Test\n---\n\n# Old\n\nold body\n';
    const result = replaceMarkdownBody(source, '# New\n\nnew body\n');
    expect(result).toBe('\uFEFF---\ntags: [one, two]\ntitle: Test\n---\n\n# New\n\nnew body\n');
  });

  it('adds a body without inventing frontmatter', () => {
    expect(replaceMarkdownBody('', 'hello')).toBe('hello');
    expect(replaceMarkdownBody('# Old', 'new')).toBe('new');
  });
});
