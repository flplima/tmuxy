/**
 * The live screen (TerminalLine) and the scroll view (renderLineToDOM) paint
 * a row the same way: both take its runs from `cellPaint`. The scroll view
 * used to keep its own copy, which had drifted — no block glyphs, and a
 * selected link lost its link class.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { TerminalLine } from '../TerminalLine';
import { renderLineToDOM } from '../terminalRendering';
import type { CellLine } from '../../../domain/wireCells';
import { wireRow } from '../../../test/cellRows';

const URL = 'https://example.com/osc';
const line = [
  ...[...'LINK'].map((c) => ({ c, s: { url: URL } })),
  { c: ' ' },
  ...[...'▀▀'].map((c) => ({ c, s: { fg: 1 } })),
] satisfies CellLine;
const selection = { startCol: 0, endCol: 1 };

function live(): HTMLElement {
  return render(<TerminalLine line={line} selectionRange={selection} />).container;
}

function scrollView(): HTMLElement {
  const row = document.createElement('div');
  renderLineToDOM(row, line, selection);
  return row;
}

/** What a row's painted runs are: tag, classes, text and the inline styles that tell them apart. */
function runs(root: HTMLElement) {
  const row = root.querySelector('.terminal-line') ?? root;
  return [...row.children].map((el) => {
    const node = el as HTMLElement;
    return {
      tag: node.tagName,
      className: node.className,
      text: node.textContent,
      href: node.getAttribute('href'),
      width: node.style.width,
      color: node.style.color,
      backgroundImage: node.style.backgroundImage !== '',
    };
  });
}

describe('one painter for both renderers', () => {
  it('paints links, a selected link, and block glyphs the same way', () => {
    const painted = runs(live());
    expect(runs(scrollView())).toEqual(painted);
    expect(painted[0]).toMatchObject({
      tag: 'A',
      className: 'terminal-hyperlink terminal-selected',
      text: 'LI',
      href: URL,
    });
    expect(painted[1]).toMatchObject({ tag: 'A', className: 'terminal-hyperlink', text: 'NK' });
    expect(painted[painted.length - 1]).toMatchObject({
      backgroundImage: true,
      color: 'transparent',
    });

    // Both the live screen and the scrollback DOM renderer open links through
    // openLinkFrom (window.open on web) rather than native anchor navigation.
    const opened: string[] = [];
    const origOpen = window.open;
    window.open = ((url: string | URL) => {
      opened.push(String(url));
      return null;
    }) as typeof window.open;
    try {
      const liveAnchor = live().querySelector('a.terminal-hyperlink') as HTMLAnchorElement;
      const scrollAnchor = scrollView().querySelector('a.terminal-hyperlink') as HTMLAnchorElement;
      expect(liveAnchor.tabIndex).toBe(-1);
      expect(scrollAnchor.tabIndex).toBe(-1);
      liveAnchor.click();
      scrollAnchor.click();
      expect(opened).toEqual([URL, URL]);
    } finally {
      window.open = origOpen;
    }
  });
});

describe('a run of glyphs that tile', () => {
  it('shares one fitted box, so a braille graph is not a span per cell', async () => {
    vi.resetModules();
    vi.doMock('../glyphFit', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../glyphFit')>()),
      glyphFit: (s: string) => (s === '⎿' || /[\u2800-\u28ff]/.test(s) ? 0.9 : null),
    }));
    const { cellRuns, rowUrlIndex } = await import('../cellPaint');
    const row = [...'⣿⣀⣿⣀⣿⣀', '⎿', '⎿'].map((c) => ({ c })) satisfies CellLine;
    const runs = cellRuns(row, null, rowUrlIndex(row, []));
    // One run for the six braille cells; each fat symbol keeps a box of its own.
    expect(runs.map((r) => [r.text, r.cells])).toEqual([
      ['⣿⣀⣿⣀⣿⣀', 6],
      ['⎿', 1],
      ['⎿', 1],
    ]);
    vi.doUnmock('../glyphFit');
  });
});

describe('a wide character’s second column', () => {
  it('is a box of its own with no text, so a copy of the row is what was printed', () => {
    const cjk = wireRow('cjk');
    const row = document.createElement('div');
    renderLineToDOM(row, cjk, null);
    const lineEl = render(<TerminalLine line={cjk} />).container.firstElementChild!;
    for (const el of [lineEl, row]) {
      expect(el.textContent).toBe('日本語abc');
      // Nine columns, nine cells of boxes: the grid does not move.
      const spans = [...el.children] as HTMLElement[];
      expect(spans.map((s) => s.textContent)).toEqual(['日', '', '本', '', '語', '', 'abc']);
      expect(spans.map((s) => s.style.width)).toEqual([
        ...Array(6).fill(spans[0].style.width),
        spans[6].style.width,
      ]);
      expect(spans[1].childNodes).toHaveLength(0);
    }
  });
});

describe('strikethrough and underline styles', () => {
  it('paints strikethrough, curly/double/dotted/dashed underlines, and underline colour in both renderers', () => {
    const styledLine: CellLine = [
      ...[...'STRIKE'].map((c) => ({ c, s: { strikethrough: true } })),
      ...[...'CURL'].map((c) => ({
        c,
        s: { underline: true, underline_style: 'curly' as const, underline_color: 1 },
      })),
      ...[...'DBL'].map((c) => ({
        c,
        s: { underline: true, underline_style: 'double' as const },
      })),
      ...[...'DOT'].map((c) => ({
        c,
        s: { underline: true, underline_style: 'dotted' as const },
      })),
      ...[...'DSH'].map((c) => ({
        c,
        s: { underline: true, underline_style: 'dashed' as const },
      })),
      ...[...'BOTH'].map((c) => ({
        c,
        s: {
          underline: true,
          underline_style: 'curly' as const,
          underline_color: { r: 255, g: 0, b: 0 },
          strikethrough: true,
        },
      })),
    ];

    const liveRoot = render(<TerminalLine line={styledLine} />).container.firstElementChild!;
    const scrollRoot = document.createElement('div');
    renderLineToDOM(scrollRoot, styledLine, null);

    for (const root of [liveRoot, scrollRoot]) {
      const spans = [...root.children] as HTMLElement[];
      expect(spans.map((s) => s.textContent)).toEqual([
        'STRIKE',
        'CURL',
        'DBL',
        'DOT',
        'DSH',
        'BOTH',
      ]);

      expect(spans[0].style.textDecorationLine).toBe('line-through');
      expect(spans[0].style.textDecorationStyle).toBe('');

      expect(spans[1].style.textDecorationLine).toBe('underline');
      expect(spans[1].style.textDecorationStyle).toBe('wavy');
      expect(spans[1].style.textDecorationColor).toBe('var(--term-red)');

      expect(spans[2].style.textDecorationLine).toBe('underline');
      expect(spans[2].style.textDecorationStyle).toBe('double');

      expect(spans[3].style.textDecorationLine).toBe('underline');
      expect(spans[3].style.textDecorationStyle).toBe('dotted');

      expect(spans[4].style.textDecorationLine).toBe('underline');
      expect(spans[4].style.textDecorationStyle).toBe('dashed');

      expect(spans[5].style.textDecorationLine).toBe('underline line-through');
      expect(spans[5].style.textDecorationStyle).toBe('wavy');
      expect(spans[5].style.textDecorationColor).toContain('rgb(255, 0, 0)');
    }
  });

  it('keeps decoration line and style on a selected cell while dropping its custom decoration colour', () => {
    const selectedLine: CellLine = [...'ERR'].map((c) => ({
      c,
      s: {
        underline: true,
        underline_style: 'curly' as const,
        underline_color: 1,
        strikethrough: true,
      },
    }));
    const sel = { startCol: 0, endCol: 2 };
    const liveRoot = render(<TerminalLine line={selectedLine} selectionRange={sel} />).container
      .firstElementChild!;
    const scrollRoot = document.createElement('div');
    renderLineToDOM(scrollRoot, selectedLine, sel);

    for (const root of [liveRoot, scrollRoot]) {
      const span = root.children[0] as HTMLElement;
      expect(span.style.textDecorationLine).toBe('underline line-through');
      expect(span.style.textDecorationStyle).toBe('wavy');
      expect(span.style.textDecorationColor).toBe('');
    }
  });
});
