import { describe, it, expect } from 'vitest';
import {
  wrapSelection,
  toggleWrapSelection,
  prefixSelectedLines,
  insertBlock,
  findTextMatches,
  replaceTextRange,
  replaceAllText,
  wikiTypeaheadContext,
  completeWikiLink,
  resolveDocDirection,
  countWords
} from '../src/lib/journal/editorAssist';

describe('selection transforms', () => {
  it('wraps selected text and keeps the inner selection', () => {
    const res = wrapSelection('Hello world', 6, 11, '**', '**');
    expect(res).toEqual({ text: 'Hello **world**', selectionStart: 8, selectionEnd: 13 });
  });

  it('inserts a placeholder when the selection is empty', () => {
    const res = wrapSelection('ab', 1, 1, '[', '](url)', 'text');
    expect(res.text).toBe('a[text](url)b');
    expect(res.text.slice(res.selectionStart, res.selectionEnd)).toBe('text');
  });

  it('toggles an existing wrapper off and falls back to wrapping when outside', () => {
    const on = toggleWrapSelection('Say **hi** now', 6, 8, '**', '**');
    expect(on.text).toBe('Say hi now');
    expect(on.text.slice(on.selectionStart, on.selectionEnd)).toBe('hi');
    const off = toggleWrapSelection('Say hi now', 4, 6, '**', '**');
    expect(off.text).toBe('Say **hi** now');
  });

  it('prefixes all touched lines and removes the prefix when every line already has it', () => {
    const text = 'one\ntwo\nthree';
    const partial = prefixSelectedLines(text, 2, 6, '- ');
    expect(partial.text).toBe('- one\n- two\nthree');
    const added = prefixSelectedLines(text, 0, text.length, '- ');
    expect(added.text).toBe('- one\n- two\n- three');
    const removed = prefixSelectedLines(added.text, 0, added.text.length, '- ');
    expect(removed.text).toBe('one\ntwo\nthree');
    // Lines that already have the prefix are left alone in a mixed block.
    const mixed = prefixSelectedLines('- one\ntwo', 0, 8, '- ');
    expect(mixed.text).toBe('- one\n- two');
  });

  it('inserts a block with newline separation only when needed', () => {
    const mid = insertBlock('abc', 1, 1, '```\ncode\n```');
    expect(mid.text).toBe('a\n```\ncode\n```\nbc');
    const atStart = insertBlock('', 0, 0, '> quote');
    expect(atStart.text).toBe('> quote');
    const onEmptyLine = insertBlock('a\n\nb', 2, 2, 'x');
    expect(onEmptyLine.text).toBe('a\nx\nb');
  });
});

describe('find and replace', () => {
  it('finds case-insensitively and case-sensitively with non-overlapping matches', () => {
    const text = 'Note note NOTE';
    expect(findTextMatches(text, 'note', false)).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 9 },
      { start: 10, end: 14 }
    ]);
    expect(findTextMatches(text, 'note', true)).toEqual([{ start: 5, end: 9 }]);
    expect(findTextMatches(text, 'aaa', true)).toEqual([]);
    expect(findTextMatches('aaaa', 'aa', true)).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 }
    ]);
    // Overlapping occurrences are not produced.
    expect(findTextMatches('aaa', 'aa', true)).toEqual([{ start: 0, end: 2 }]);
    expect(findTextMatches(text, '', false)).toEqual([]);
  });

  it('replaces a range and replaces all matches reporting the count', () => {
    const replaced = replaceTextRange('Hello world', { start: 6, end: 11 }, 'there');
    expect(replaced).toEqual({ text: 'Hello there', selectionStart: 11, selectionEnd: 11 });
    const all = replaceAllText('ذكر ذكر Dhikr', 'ذكر', 'أذكار', true);
    expect(all).toEqual({ text: 'أذكار أذكار Dhikr', count: 2 });
    expect(replaceAllText('abc', 'x', 'y', false)).toEqual({ text: 'abc', count: 0 });
  });
});

describe('wiki-link typeahead', () => {
  it('detects an open [[fragment before the cursor', () => {
    const content = 'See [[Wel';
    expect(wikiTypeaheadContext(content, content.length)).toEqual({ replaceStart: 6, replaceEnd: 9, query: 'Wel' });
    expect(wikiTypeaheadContext('See [[Wel]]', 11)).toBeNull();
    expect(wikiTypeaheadContext('See ![pic', 9)).toBeNull();
    expect(wikiTypeaheadContext('See [[Page|Ali', 14)).toBeNull();
    expect(wikiTypeaheadContext('See [[Page#Head', 15)).toBeNull();
  });

  it('ignores brackets inside inline code and fenced code blocks', () => {
    expect(wikiTypeaheadContext('text `[[x', 9)).toBeNull();
    expect(wikiTypeaheadContext('```\n[[x', 8)).toBeNull();
    expect(wikiTypeaheadContext('text [[x\nother', 12)).toBeNull();
    expect(wikiTypeaheadContext('a [[b', -1)).toBeNull();
    expect(wikiTypeaheadContext('a [[b', 99)).toBeNull();
  });

  it('completes the link with optional display text and places the caret after it', () => {
    const content = 'See [[Wel and more';
    const ctx = wikiTypeaheadContext('See [[Wel', 9)!;
    const done = completeWikiLink(content, ctx, 'Welcome Guide');
    expect(done.text).toBe('See [[Welcome Guide]] and more');
    expect(done.selectionStart).toBe('See [[Welcome Guide]]'.length);
    const aliased = completeWikiLink(content, ctx, 'Welcome Guide', '  Intro ');
    expect(aliased.text).toBe('See [[Welcome Guide|Intro]] and more');
    const blankDisplay = completeWikiLink(content, ctx, 'Welcome Guide', '   ');
    expect(blankDisplay.text).toBe('See [[Welcome Guide]] and more');
  });
});

describe('direction and word count', () => {
  it('prefers explicit document direction, then global preference, then script ratio', () => {
    expect(resolveDocDirection('rtl', 'ltr', 'Hello')).toBe('rtl');
    expect(resolveDocDirection('ltr', 'rtl', 'مرحبا')).toBe('ltr');
    expect(resolveDocDirection(undefined, 'ltr', 'مرحبا')).toBe('ltr');
    expect(resolveDocDirection('auto', 'rtl', 'Hello world')).toBe('rtl');
    expect(resolveDocDirection('auto', 'auto', 'مرحبا بالعالم')).toBe('rtl');
    expect(resolveDocDirection('auto', 'auto', 'Hello world')).toBe('ltr');
    // Mixed Arabic + Latin: majority wins, ties default to ltr.
    expect(resolveDocDirection(undefined, 'auto', 'مرحبا Hello')).toBe('ltr');
    expect(resolveDocDirection(undefined, 'auto', 'مرحبا يا Hello')).toBe('rtl');
  });

  it('counts words for Latin and Arabic while skipping frontmatter and code fences', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('---\ntitle: A B C\n---\n# Heading\n\nHello **world** and `code`')).toBe(5);
    expect(countWords('واحد اثنان ثلاثة')).toBe(3);
    expect(countWords('```js\nconst x = 1;\n```\n\nword')).toBe(1);
  });
});
