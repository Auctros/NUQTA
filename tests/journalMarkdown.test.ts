import { describe, it, expect } from 'vitest';
import {
  parseFrontmatter,
  stringifyFrontmatter,
  setFrontmatterField,
  stripFrontmatter,
  splitMarkdownSegments,
  extractInlineTags,
  normalizeTag,
  normalizeFrontmatterTags,
  normalizeAliases,
  parseWikiLinkInner,
  extractWikiLinks,
  wikiLinksToMarkdown,
  rewriteWikiLinks,
  toggleTaskAtIndex,
  renderJournalMarkdown,
  highlightCode,
  highlightMarkdownSource,
  extractSourceOutline,
  excerptAround,
  replaceExternalImageNode,
  decodeWikiTarget,
  WIKI_HREF_PREFIX
} from '../src/lib/journal/markdown';

describe('YAML frontmatter', () => {
  it('parses frontmatter, keeps the body and tolerates a BOM', () => {
    const src = '\uFEFF---\ntitle: Welcome\ntags: [one, two]\ncustom: 42\n---\n# Body\n';
    const split = parseFrontmatter(src);
    expect(split.present).toBe(true);
    expect(split.error).toBeNull();
    expect(split.data).toEqual({ title: 'Welcome', tags: ['one', 'two'], custom: 42 });
    expect(split.body).toBe('# Body\n');
    expect(stripFrontmatter(src)).toBe('# Body\n');
  });

  it('reports malformed YAML without throwing and still exposes the body', () => {
    const split = parseFrontmatter('---\n: : :\n  bad: [\n---\nhidden text');
    expect(split.present).toBe(true);
    expect(split.error).not.toBeNull();
    expect(split.body).toBe('hidden text');
  });

  it('returns empty data when there is no frontmatter block', () => {
    const split = parseFrontmatter('plain body');
    expect(split).toMatchObject({ present: false, data: {}, body: 'plain body', error: null });
    expect(stringifyFrontmatter({})).toBe('');
    expect(stringifyFrontmatter({ title: 'A' })).toContain('title: A');
  });

  it('updates one field while preserving unknown fields, key order-independent and body', () => {
    const src = '---\ntitle: Old\naliases:\n  - first\ncustom-field: preserved\n---\nLine one\n';
    const next = setFrontmatterField(src, 'title', 'New');
    const split = parseFrontmatter(next);
    expect(split.data.title).toBe('New');
    expect(split.data['custom-field']).toBe('preserved');
    expect(split.data.aliases).toEqual(['first']);
    expect(split.body).toBe('Line one\n');
  });

  it('deletes a field when the value is empty or null', () => {
    const src = '---\ntitle: Keep\nstatus: active\n---\nBody\n';
    const split = parseFrontmatter(setFrontmatterField(src, 'status', ''));
    expect(split.data.status).toBeUndefined();
    expect(split.data.title).toBe('Keep');
  });

  it('adds a frontmatter block when the document has none (unless value is empty)', () => {
    expect(setFrontmatterField('Body only', 'status', '')).toBe('Body only');
    const next = setFrontmatterField('Body only', 'status', 'draft');
    expect(parseFrontmatter(next).data).toEqual({ status: 'draft' });
    expect(parseFrontmatter(next).body).toBe('Body only');
  });

  it('never destroys malformed frontmatter when editing a property', () => {
    const broken = '---\nthis: is: broken\n---\nBody\n';
    expect(setFrontmatterField(broken, 'title', 'X')).toBe(broken);
  });
});

describe('tags + aliases', () => {
  it('extracts inline tags from prose, ignoring headings, code and hex colours', () => {
    const md = [
      '# Heading Title',
      'Text #Knowledge and #عربي/sub with #123 and #fff and #abc123 and #trail/.',
      '`#notatag` and',
      '```js',
      'const x = "#codeTag";',
      '```',
      'Another #knowledge duplicate and (#paren).'
    ].join('\n');
    expect(extractInlineTags(md)).toEqual(['knowledge', 'عربي/sub', 'trail', 'paren']);
  });

  it('normalises tags and aliases', () => {
    expect(normalizeTag('  ##Hello ')).toBe('hello');
    expect(normalizeFrontmatterTags(['One, two', 'TWO', '#three'])).toEqual(['one', 'two', 'three']);
    expect(normalizeFrontmatterTags('a b')).toEqual(['a', 'b']);
    expect(normalizeFrontmatterTags(123)).toEqual([]);
    expect(normalizeAliases(['Start', ' Start ', '', 'Intro'])).toEqual(['Start', 'Intro']);
    expect(normalizeAliases('Solo')).toEqual(['Solo']);
  });
});

describe('code-aware segmentation', () => {
  it('marks fenced blocks, indented lines and inline code as code', () => {
    const src = 'prose `code` tail\n```\nfenced\n```\n    indented\nend\n';
    const segments = splitMarkdownSegments(src);
    expect(segments.filter((s) => s.code).map((s) => s.text).join('')).toContain('`code`');
    expect(segments.filter((s) => s.code).map((s) => s.text).join('')).toContain('fenced\n');
    expect(segments.filter((s) => !s.code).map((s) => s.text).join('')).toBe('prose  tail\nend\n');
  });
});

describe('wiki links', () => {
  it('parses page, heading, display and target', () => {
    expect(parseWikiLinkInner('Page#Heading|Shown')).toEqual({
      page: 'Page',
      heading: 'Heading',
      display: 'Shown',
      target: 'Page#Heading'
    });
    expect(parseWikiLinkInner('Solo')).toEqual({ page: 'Solo', heading: null, display: 'Solo', target: 'Solo' });
    expect(parseWikiLinkInner('   ')).toBeNull();
    expect(parseWikiLinkInner('#only-heading')).toBeNull();
  });

  it('extracts links only from prose, preserving raw text and offsets', () => {
    const md = 'Start [[First]] and `[[Code]]` and [[Page#H|Label]]\n```\n[[Fence]]\n```\n';
    const links = extractWikiLinks(md);
    expect(links.map((l) => l.raw)).toEqual(['[[First]]', '[[Page#H|Label]]']);
    expect(links[0]).toMatchObject({ page: 'First', start: 6, end: 15 });
    expect(links[1]).toMatchObject({ page: 'Page', heading: 'H', display: 'Label' });
  });

  it('converts prose wiki links to internal markdown links and leaves code alone', () => {
    const md = 'See [[Welcome Guide]] and [[ملاحظة|عرض]].\n`[[Code]]`';
    const converted = wikiLinksToMarkdown(md);
    expect(converted).toContain('[Welcome Guide](nuqta-wikilink:');
    expect(converted).toContain('[عرض](nuqta-wikilink:');
    expect(converted).toContain('`[[Code]]`');
    const match = /nuqta-wikilink:([0-9a-f]+)/.exec(converted)!;
    expect(decodeWikiTarget(match[1])).toBe('Welcome Guide');
  });

  it('rewrites links for rename, keeping explicit display text and heading', () => {
    const md = '[[Old]] [[Old#Part]] [[Old|Alias text]] `[[Old]]`';
    const { content, changed } = rewriteWikiLinks(md, (l) => l.page === 'Old', 'New Name');
    expect(changed).toBe(true);
    expect(content).toBe('[[New Name]] [[New Name#Part]] [[New Name|Alias text]] `[[Old]]`');
  });

  it('returns changed=false when nothing matches', () => {
    const md = '[[Other]]';
    expect(rewriteWikiLinks(md, () => false, 'X')).toEqual({ content: md, changed: false });
  });
});

describe('task toggling', () => {
  it('toggles the nth task and ignores checkboxes inside code fences', () => {
    const src = '- [ ] One\n- [x] Two\n```\n- [ ] Fake\n```\n1. [ ] Three\n';
    const first = toggleTaskAtIndex(src, 0)!;
    expect(first.checked).toBe(true);
    expect(first.content).toBe('- [x] One\n- [x] Two\n```\n- [ ] Fake\n```\n1. [ ] Three\n');
    const second = toggleTaskAtIndex(first.content, 1)!;
    expect(second.checked).toBe(false);
    const third = toggleTaskAtIndex(second.content, 2)!;
    expect(third.checked).toBe(true);
    expect(third.content).toContain('1. [x] Three');
    expect(toggleTaskAtIndex(src, 3)).toBeNull();
  });
});

describe('renderJournalMarkdown', () => {
  const render = (md: string, opts?: Parameters<typeof renderJournalMarkdown>[1]) => renderJournalMarkdown(md, opts);

  it('builds an outline with stable ids and counts tasks', () => {
    const md = '---\ntitle: Doc\n---\n# Title\n\n## Section A\n\n- [ ] one\n- [x] two\n\n### Deep <!-- drop -->\n';
    const out = render(md);
    expect(out.outline.map((h) => [h.level, h.text])).toEqual([
      [1, 'Title'],
      [2, 'Section A'],
      [3, 'Deep']
    ]);
    expect(out.outline[0].id).toMatch(/^jh-0-title$/);
    expect(out.taskCount).toBe(2);
    expect(out.html).toContain('data-task-index="0"');
    expect(out.html).toContain('data-task-index="1"');
    expect(out.html).not.toContain('---');
  });

  it('prefixes heading ids so split panes never collide', () => {
    const out = render('# A', { idPrefix: 'split-1' });
    expect(out.outline[0].id).toBe('split-1-0-a');
  });

  it('strips scripts, event handlers, javascript URLs, styles and forms', () => {
    const hostile = [
      '<script>window.__pwned = true</script>',
      '<img src="x" onerror="window.__pwned = true" />',
      '<a href="javascript:alert(1)" onclick="evil()">click</a>',
      '<div style="color:red" class="ok">styled</div>',
      '<iframe src="https://evil.example"></iframe>',
      '<form action="https://evil.example"><input name="x"></form>'
    ].join('\n\n');
    const out = render(hostile);
    expect(out.html).not.toMatch(/<script/i);
    expect(out.html).not.toMatch(/onerror|onclick|javascript:/i);
    expect(out.html).not.toMatch(/<iframe|style=/i);
    expect(out.html).not.toMatch(/<form/i);
    expect(out.html).toContain('click');
  });

  it('resolves wiki links with status classes and never leaves the internal scheme as href', () => {
    const md = '[[Found]] [[ByAlias]] [[Missing]]';
    const resolver = (target: string) => {
      if (target === 'Found') return { status: 'resolved' as const, id: 'd1', title: 'Found' };
      if (target === 'ByAlias') return { status: 'ambiguous' as const, id: null, title: 'ByAlias' };
      return { status: 'missing' as const, id: null, title: target };
    };
    const out = render(md, { resolveWikiLink: resolver });
    expect(out.html).not.toContain(WIKI_HREF_PREFIX());
    expect(out.html).toContain('data-wikilink="Found" data-wikilink-status="resolved"');
    expect(out.html).toContain('data-wikilink="ByAlias" data-wikilink-status="ambiguous"');
    expect(out.html).toContain('data-wikilink="Missing" data-wikilink-status="missing"');
    expect(out.html).toContain('j-wikilink-missing');
    expect(out.html).not.toContain('target="_blank"');
  });

  it('marks external links safe and neutralises relative links', () => {
    const out = render('[external](https://example.com) [local](other.md) [anchor](#part)');
    expect(out.html).toMatch(/href="https:\/\/example\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer nofollow"/);
    expect(out.html).toContain('data-unresolved-link="other.md"');
    expect(out.html).toContain('j-heading-link');
  });

  it('resolves internal attachments and degrades to a placeholder when missing', () => {
    const out = render('![Shot](nuqta-asset://asset-1) ![Gone](nuqta-asset://asset-2)', {
      resolveAssetUrl: (id) => (id === 'asset-1' ? 'data:image/png;base64,AAAA' : null)
    });
    expect(out.html).toContain('src="data:image/png;base64,AAAA"');
    expect(out.html).toContain('data-asset-id="asset-1"');
    expect(out.html).toContain('j-missing-asset');
    expect(out.html).toContain('Missing attachment: Gone');
  });

  it('never auto-loads external images and blocks inline data images', () => {
    const out = render('![Alt](https://evil.example/track.png)\n\n![Inline](data:image/png;base64,AAAA)');
    expect(out.html).not.toContain('<img');
    expect(out.html).not.toMatch(/\ssrc="https:\/\/evil\.example/);
    expect(out.html).toContain('j-external-image');
    expect(out.html).toContain('data-external-src="https://evil.example/track.png"');
    expect(out.html).toContain('Blocked inline image: Inline');
  });

  it('injects an external image only through the explicit helper', () => {
    const host = document.createElement('div');
    const button = document.createElement('button');
    button.setAttribute('data-external-src', 'https://example.com/a.png');
    host.appendChild(button);
    expect(replaceExternalImageNode(button)).toBe(true);
    const img = host.querySelector('img')!;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('https://example.com/a.png');
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');

    const unsafeHost = document.createElement('div');
    const unsafe = document.createElement('button');
    unsafe.setAttribute('data-external-src', 'javascript:alert(1)');
    unsafeHost.appendChild(unsafe);
    expect(replaceExternalImageNode(unsafe)).toBe(false);
    expect(unsafeHost.firstElementChild).toBe(unsafe);
  });

  it('syntax-highlights known code languages and escapes unknown ones', () => {
    const out = render('```js\nconst answer = 1;\n```\n\n```unknownlang\n<b>x</b>\n```');
    expect(out.html).toContain('class="j-code-block"');
    expect(out.html).toContain('language-js');
    expect(out.html).toContain('hljs');
    expect(out.html).not.toContain('<b>x</b>');
    expect(highlightCode('a < b', 'not-a-language')).toBe('a &lt; b');
    expect(highlightMarkdownSource('# hi')).toContain('hi');
  });

  it('applies WYSIWYG alignment markers without leaking the comment', () => {
    const out = render('Centered **text** <!-- nq-align:center -->\n\n# Right <!-- nq-align:right -->');
    expect(out.html).toContain('<p align="center">Centered <strong>text</strong></p>');
    expect(out.html).toContain('<h1 align="right"');
    expect(out.html).toContain('>Right</h1>');
    expect(out.html).not.toContain('nq-align');
  });

  it('renders GFM tables and task items', () => {
    const out = render('| a | b |\n| - | - |\n| 1 | 2 |\n\n- [ ] Task\n');
    expect(out.html).toContain('<table>');
    expect(out.html).toContain('<td>1</td>');
    expect(out.html).toContain('j-task-item');
    expect(out.html).toContain('j-task-checkbox');
    expect(out.html).not.toContain('disabled=""');
  });
});

describe('source outline + excerpts', () => {
  it('extracts ATX headings while skipping frontmatter and fenced code', () => {
    const src = '---\ntitle: X\n# not a heading\n---\n# One\n```md\n## Inside fence\n```\n## Two **bold** [link](x)\nTitle\n=====\n### Three ###\n';
    const outline = extractSourceOutline(src);
    expect(outline.map((i) => [i.level, i.text])).toEqual([
      [1, 'One'],
      [2, 'Two bold link'],
      [3, 'Three']
    ]);
    expect(outline[0].index).toBe(0);
    expect(outline[1].line).toBeGreaterThan(outline[0].line);
  });

  it('excerpts around a match and strips frontmatter', () => {
    const body = '---\ntitle: X\n---\nThe quick brown fox jumps over the lazy dog.';
    const idx = body.indexOf('brown');
    const snippet = excerptAround(body, idx, 5, 12);
    expect(snippet).toContain('brown');
    expect(snippet).not.toContain('title:');
  });
});
