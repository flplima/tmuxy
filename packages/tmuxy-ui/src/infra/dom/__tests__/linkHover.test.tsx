import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { createActor } from 'xstate';
import { Terminal } from '../../../components/terminal/Terminal';
import { renderLineToDOM } from '../../../components/terminal/terminalRendering';
import { detectUrlsAcrossRows } from '../../../components/terminal/urlDetect';
import {
  createLinkModifierActor,
  LINK_MODIFIER_CLASS,
} from '../../../machines/actors/linkModifierActor';
import { setLinkHot } from '../../../components/terminal/linkHover';
import { clearHotAutolinks } from '../linkHover';
import { TERMINAL_CONTENT, TERMINAL_LINE, TERMINAL_LINK_HOT } from '../terminalDom';
import type { CellLine, CellStyle, PaneContent, TerminalCell } from '../../../domain/wireCells';

function row(text: string, style?: CellStyle): CellLine {
  return [...text].map((c): TerminalCell => (style ? { c, s: style } : { c }));
}

function hotFlags(anchors: NodeListOf<Element> | Element[]): boolean[] {
  return [...anchors].map((a) => a.classList.contains(TERMINAL_LINK_HOT));
}

describe('linkHover instance grouping', () => {
  afterEach(() => {
    clearHotAutolinks();
    document.body.classList.remove(LINK_MODIFIER_CLASS);
  });

  it('highlights only the hovered occurrence when the same URL appears on separate lines', () => {
    const url = 'https://example.com/same';
    const content: PaneContent = [row(`first ${url}`), row(`second ${url}`)];
    const { container } = render(<Terminal content={content} width={40} height={2} />);

    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(2);

    fireEvent.mouseOver(links[0]);
    expect(hotFlags(links)).toEqual([true, false]);

    fireEvent.mouseOut(links[0]);
    expect(hotFlags(links)).toEqual([false, false]);

    fireEvent.mouseOver(links[1]);
    expect(hotFlags(links)).toEqual([false, true]);
  });

  it('highlights only the hovered occurrence when the same URL appears twice on one line', () => {
    const url = 'https://example.com/dup';
    const content: PaneContent = [row(`${url} ${url}`)];
    const { container } = render(<Terminal content={content} width={60} height={1} />);

    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(2);

    fireEvent.mouseOver(links[0]);
    expect(hotFlags(links)).toEqual([true, false]);

    fireEvent.mouseOver(links[1]);
    expect(hotFlags(links)).toEqual([false, true]);

    fireEvent.mouseOut(links[1]);
    expect(hotFlags(links)).toEqual([false, false]);
  });

  it('highlights every wrapped fragment of the hovered URL without lighting a second occurrence', () => {
    // 10-col pane: each occurrence wraps across 2 rows; a blank line separates them.
    const content: PaneContent = [
      row('https://ab'),
      row('cd.test/1'),
      row(''),
      row('https://ab'),
      row('cd.test/1'),
    ];
    const { container } = render(<Terminal content={content} width={10} height={5} />);

    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(4);
    expect([...links].every((a) => a.getAttribute('href') === 'https://abcd.test/1')).toBe(true);

    // Hovering either row of the first wrapped instance lights rows 0 & 1 only.
    fireEvent.mouseOver(links[0]);
    expect(hotFlags(links)).toEqual([true, true, false, false]);

    fireEvent.mouseOver(links[1]);
    expect(hotFlags(links)).toEqual([true, true, false, false]);

    // Hovering the second wrapped instance lights rows 3 & 4 only.
    fireEvent.mouseOver(links[2]);
    expect(hotFlags(links)).toEqual([false, false, true, true]);

    fireEvent.mouseOut(links[2]);
    expect(hotFlags(links)).toEqual([false, false, false, false]);
  });

  it('highlights both rows of a program-wrapped URL without lighting a second identical one', () => {
    const pane = 40;
    const url = 'https://example.com/docs/a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5';
    const content: PaneContent = [
      row(`⏺ See ${url.slice(0, 30)}`),
      row(`  ${url.slice(30)}`),
      row(''),
      row(`⏺ See ${url.slice(0, 30)}`),
      row(`  ${url.slice(30)}`),
    ];
    const { container } = render(<Terminal content={content} width={pane} height={5} />);

    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(4);

    fireEvent.mouseOver(links[0]);
    expect(hotFlags(links)).toEqual([true, true, false, false]);

    fireEvent.mouseOver(links[3]);
    expect(hotFlags(links)).toEqual([false, false, true, true]);
  });

  it('highlights all styled runs of one autolink occurrence without lighting another occurrence', () => {
    const url = 'https://ex.test/a';
    const styledLine: CellLine = [
      ...[...url.slice(0, 8)].map((c) => ({ c, s: { fg: 1 } })),
      ...[...url.slice(8)].map((c) => ({ c, s: { fg: 2 } })),
    ];
    const content: PaneContent = [styledLine, row(url)];
    const { container } = render(<Terminal content={content} width={40} height={2} />);

    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(3);

    fireEvent.mouseOver(links[0]);
    expect(hotFlags(links)).toEqual([true, true, false]);

    fireEvent.mouseOver(links[2]);
    expect(hotFlags(links)).toEqual([false, false, true]);
  });

  it('groups scrollback DOM rows per logical-line occurrence via firstRow', () => {
    const pre = document.createElement('pre');
    pre.className = TERMINAL_CONTENT;
    document.body.appendChild(pre);
    try {
      const firstGroup = [row('https://ab'), row('cd.test/1')];
      const secondGroup = [row('https://ab'), row('cd.test/1')];
      const urls10 = detectUrlsAcrossRows(firstGroup, 10, 10);
      const urls20 = detectUrlsAcrossRows(secondGroup, 10, 20);

      const mountRow = (absRow: number, line: CellLine, urls: (typeof urls10)[number]) => {
        const div = document.createElement('div');
        div.className = TERMINAL_LINE;
        div.dataset.row = String(absRow);
        renderLineToDOM(div, line, null, urls);
        pre.appendChild(div);
      };
      mountRow(10, firstGroup[0], urls10[0]);
      mountRow(11, firstGroup[1], urls10[1]);
      mountRow(20, secondGroup[0], urls20[0]);
      mountRow(21, secondGroup[1], urls20[1]);

      const links = pre.querySelectorAll('a.terminal-autolink');
      expect(links).toHaveLength(4);

      setLinkHot(links[0], true);
      expect(hotFlags(links)).toEqual([true, true, false, false]);

      setLinkHot(links[3], true);
      expect(hotFlags(links)).toEqual([false, false, true, true]);
    } finally {
      pre.remove();
    }
  });

  describe('OSC 8 hyperlinks', () => {
    it('highlights only the hovered OSC 8 occurrence across separate lines and same line', () => {
      const url = 'https://example.com/osc';
      const content: PaneContent = [
        [...row('one', { url }), { c: ' ' }, ...row('two', { url })],
        row('three', { url }),
      ];
      const { container } = render(<Terminal content={content} width={20} height={2} />);

      const links = container.querySelectorAll('a.terminal-hyperlink');
      expect(links).toHaveLength(3);

      fireEvent.mouseOver(links[0]);
      expect(hotFlags(links)).toEqual([true, false, false]);

      fireEvent.mouseOver(links[1]);
      expect(hotFlags(links)).toEqual([false, true, false]);

      fireEvent.mouseOver(links[2]);
      expect(hotFlags(links)).toEqual([false, false, true]);
    });

    it('highlights adjacent styled runs and soft-wrapped rows of one OSC 8 link, not another copy', () => {
      const url = 'https://example.com/wrap-osc';
      // 6-col pane: row 0 fills all 6 cells (soft-wrapped) into row 1; row 2 is a second copy.
      const content: PaneContent = [
        [...row('AB', { url, fg: 1 }), ...row('CDEF', { url, fg: 2 })],
        row('GH', { url, fg: 2 }),
        row('OTHER', { url }),
      ];
      const { container } = render(<Terminal content={content} width={6} height={3} />);

      const links = container.querySelectorAll('a.terminal-hyperlink');
      expect(links).toHaveLength(4); // AB, CDEF, GH, OTHER

      fireEvent.mouseOver(links[0]);
      expect(hotFlags(links)).toEqual([true, true, true, false]);

      fireEvent.mouseOver(links[2]);
      expect(hotFlags(links)).toEqual([true, true, true, false]);

      fireEvent.mouseOver(links[3]);
      expect(hotFlags(links)).toEqual([false, false, false, true]);
    });
  });
});

describe('linkModifierActor and CSS hover affordance', () => {
  const originalPlatform = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');

  beforeEach(() => {
    Object.defineProperty(navigator, 'platform', {
      value: 'MacIntel',
      configurable: true,
    });
  });

  afterEach(() => {
    clearHotAutolinks();
    document.body.classList.remove(LINK_MODIFIER_CLASS);
    vi.restoreAllMocks();
    if (originalPlatform) {
      Object.defineProperty(Navigator.prototype, 'platform', originalPlatform);
    }
  });

  it('arms autolinks on Cmd without highlighting non-hovered ones, and lights the link under a stationary pointer', () => {
    const content: PaneContent = [row('https://ab'), row('cd.test/1'), row('https://other.test')];
    const { container } = render(<Terminal content={content} width={10} height={3} />);
    const links = container.querySelectorAll('a.terminal-autolink');
    expect(links).toHaveLength(3);

    const actor = createActor(createLinkModifierActor()).start();
    try {
      // Holding Cmd over blank space adds the body class but lights nothing.
      const elementFromPoint = vi.fn().mockReturnValue(container);
      document.elementFromPoint = elementFromPoint;
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5 }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true }));

      expect(document.body.classList.contains(LINK_MODIFIER_CLASS)).toBe(true);
      expect(hotFlags(links)).toEqual([false, false, false]);

      // Release Cmd, rest the pointer over fragment 0 of the wrapped URL, then press Cmd.
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta', metaKey: false }));
      elementFromPoint.mockReturnValue(links[0]);
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 20, clientY: 10 }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true }));

      expect(hotFlags(links)).toEqual([true, true, false]);

      // Releasing Cmd clears hot autolinks so pressing Cmd elsewhere later won't re-light them.
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta', metaKey: false }));
      expect(document.body.classList.contains(LINK_MODIFIER_CLASS)).toBe(false);
      expect(hotFlags(links)).toEqual([false, false, false]);

      elementFromPoint.mockReturnValue(container);
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5 }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true }));
      expect(hotFlags(links)).toEqual([false, false, false]);
    } finally {
      actor.stop();
    }
  });

  it('releasing Cmd clears hot autolinks without disturbing a hovered OSC 8 hyperlink', () => {
    const content: PaneContent = [
      row('OSC', { url: 'https://example.com/osc' }),
      row('https://example.com/auto'),
    ];
    const { container } = render(<Terminal content={content} width={30} height={2} />);
    const osc = container.querySelector('a.terminal-hyperlink')!;
    const auto = container.querySelector('a.terminal-autolink')!;

    const actor = createActor(createLinkModifierActor()).start();
    try {
      fireEvent.mouseOver(osc);
      expect(osc.classList.contains(TERMINAL_LINK_HOT)).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta', metaKey: false }));

      expect(osc.classList.contains(TERMINAL_LINK_HOT)).toBe(true);
      expect(auto.classList.contains(TERMINAL_LINK_HOT)).toBe(false);
    } finally {
      actor.stop();
    }
  });

  it('CSS underlines .terminal-autolink only on hover / .terminal-link-hot while modifier is held', () => {
    const css = readFileSync(resolve(__dirname, '../../../styles/terminal.css'), 'utf8');
    const armedRule = css.match(/\.link-modifier-held\s+\.terminal-autolink\s*\{([^}]*)\}/);
    const hoverRule = css.match(
      /\.link-modifier-held\s+\.terminal-autolink:hover,\s*\.link-modifier-held\s+\.terminal-autolink\.terminal-link-hot\s*\{([^}]*)\}/,
    );

    expect(armedRule).not.toBeNull();
    expect(armedRule![1]).toContain('pointer-events: auto');
    expect(armedRule![1]).toContain('cursor: pointer');
    expect(armedRule![1]).not.toMatch(/text-decoration\s*:/);

    expect(hoverRule).not.toBeNull();
    expect(hoverRule![1]).toContain('text-decoration: underline');
  });
});
