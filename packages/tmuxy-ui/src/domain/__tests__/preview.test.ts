import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isPreviewResource,
  parsePreviewLines,
  previewKind,
  previewResourcePath,
  splitFrontMatter,
} from '../preview';

const MIME_RS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../tmuxy-core/src/mime.rs',
);

describe('the preview rules the server holds', () => {
  // The server's table of file types decides what a preview shows and what a
  // document may link; the client's copy only spares a round trip, so it
  // must agree with it row for row.
  it('agree with every row of tmuxy-core mime::FILE_TYPES', () => {
    const rows = [
      ...readFileSync(MIME_RS, 'utf8').matchAll(/t\("([a-z0-9]+)", "[^"]+", PreviewUse::(\w+)\)/g),
    ];
    expect(rows.length).toBeGreaterThan(10);
    for (const [, ext, use] of rows) {
      expect(isPreviewResource(`a.${ext}`), ext).toBe(use === 'Resource');
      const kind = use === 'Html' ? 'html' : use === 'Markdown' ? 'markdown' : null;
      expect(previewKind(`a.${ext}`), ext).toBe(kind);
    }
  });
});

describe('preview resource paths', () => {
  it('normalises what a document wrote into the path read_preview takes', () => {
    expect(previewResourcePath('img/logo.png')).toBe('img/logo.png');
    expect(previewResourcePath('./css/../img/logo.png?v=2#x')).toBe('img/logo.png');
    expect(previewResourcePath('my%20pic.png')).toBe('my pic.png');
    // Relative to a stylesheet in a subfolder.
    expect(previewResourcePath('../fonts/a.woff2', 'css/site.css')).toBe('fonts/a.woff2');
  });

  it('refuses what a preview never reads', () => {
    for (const ref of [
      'https://example.com/a.png',
      '//cdn.example.com/a.js',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '#section',
      '/etc/passwd.css',
      '../secret.css',
      'css/../../secret.css',
      '.env.css',
      '.git/hooks/x.js',
      'notes.txt',
      'id_rsa',
      'a\\b.css',
      '%00.css',
      '%E0%A4%A.css',
      '',
    ]) {
      expect(previewResourcePath(ref), ref).toBeNull();
    }
    expect(previewResourcePath('../../x.png', 'css/site.css')).toBeNull();
  });

  it('knows a page from a document from anything else', () => {
    expect(previewKind('/a/Index.HTML')).toBe('html');
    expect(previewKind('notes.markdown')).toBe('markdown');
    expect(previewKind('notes.txt')).toBeNull();
  });
});

describe('preview widget lines', () => {
  it('reads the file, the rev and the theme flag', () => {
    expect(parsePreviewLines(['__FILE__:notes.md', '__REV__:12-34'])).toEqual({
      file: 'notes.md',
      rev: '12-34',
      themed: true,
      data: '',
    });
    expect(parsePreviewLines(['__NO_THEME__', '__FILE__:a.html', '__REV__:1']).themed).toBe(false);
  });

  it('reads the one line a short pane has room for', () => {
    const short = { file: '', rev: '1-2', data: 'missing', themed: true };
    expect(parsePreviewLines(['__REV__:1-2 __DATA__:missing'])).toEqual(short);
    expect(parsePreviewLines(['__REV__:1-2 __DATA__:missing __NO_THEME__'])).toEqual({
      ...short,
      themed: false,
    });
    expect(parsePreviewLines(['__REV__:1-2 __NO_THEME__'])).toEqual({
      ...short,
      data: '',
      themed: false,
    });
  });

  it('takes the last rev on a line rewritten in place', () => {
    expect(parsePreviewLines(['__REV__:old__REV__:new']).rev).toBe('new');
  });
});

describe('markdown front matter', () => {
  it('takes the YAML between the opening fences off the document', () => {
    expect(splitFrontMatter('---\ntitle: Notes\ntags: [a, b]\n---\n# Notes\n')).toEqual({
      frontMatter: 'title: Notes\ntags: [a, b]',
      body: '# Notes\n',
    });
    // `...` closes it too, CRLF and a BOM are the same document, and an empty
    // block is still a block.
    expect(splitFrontMatter('\uFEFF---\r\na: 1\r\n...\r\nText')).toEqual({
      frontMatter: 'a: 1',
      body: 'Text',
    });
    expect(splitFrontMatter('---\n---\nText')).toEqual({ frontMatter: '', body: 'Text' });
    // It ends at the first closing fence, not a rule further down.
    expect(splitFrontMatter('---\na: 1\n---\nx\n\n---\n')).toEqual({
      frontMatter: 'a: 1',
      body: 'x\n\n---\n',
    });
  });

  it('leaves a document that does not open with it as it is', () => {
    for (const text of [
      '# Title\n\n---\na: 1\n---\n', // not at the top
      '---\na: 1\n', // never closed
      '----\na: 1\n----\n', // a longer rule
      ' ---\na: 1\n---\n', // indented
    ]) {
      expect(splitFrontMatter(text)).toEqual({ frontMatter: null, body: text });
    }
  });
});

describe('the data line', () => {
  it('is the text after the marker, trimmed; empty when there is none', () => {
    expect(parsePreviewLines(['__FILE__:a.html', '__REV__:1', '__DATA__:12-34 ']).data).toBe(
      '12-34',
    );
    expect(parsePreviewLines(['__DATA__:missing']).data).toBe('missing');
    expect(parsePreviewLines(['__FILE__:a.html', '__REV__:1']).data).toBe('');
  });

  it('is the first line that starts with the marker, and never a line a page emitted', () => {
    expect(parsePreviewLines(['__DATA__:one', '__DATA__:two']).data).toBe('one');
    expect(parsePreviewLines(['{"emit":"__DATA__:forged"}', '__DATA__:real']).data).toBe('real');
    expect(parsePreviewLines(['{"emit":"__DATA__:forged"}']).data).toBe('');
    expect(parsePreviewLines(['__REV__:5', '__DATA__:d']).rev).toBe('5');
  });
});
