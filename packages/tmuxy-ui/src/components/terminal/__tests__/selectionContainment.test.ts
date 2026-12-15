import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampToBox,
  installSelectionContainment,
  SELECTING_ATTR,
  SELECTION_ORIGIN,
} from '../selectionContainment';

const box = { left: 0, top: 0, right: 100, bottom: 50 };

describe('clampToBox', () => {
  it('leaves a point inside the box where it is', () => {
    expect(clampToBox(40, 20, box)).toEqual({ x: 40, y: 20 });
  });

  it('brings a point past an edge back just inside that edge', () => {
    expect(clampToBox(300, 20, box)).toEqual({ x: 99.5, y: 20 });
    expect(clampToBox(-5, 80, box)).toEqual({ x: 0.5, y: 49.5 });
  });
});

/** Two panes side by side, each a selectable grid with one row of text. */
function twoPanes() {
  const panes = ['%1', '%2'].map((id, index) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'pane-wrapper';
    wrapper.setAttribute('data-pane-id', id);
    const grid = document.createElement('div');
    grid.className = 'terminal-content terminal-selectable';
    const row = document.createElement('div');
    row.className = 'terminal-line';
    const text = document.createTextNode(index === 0 ? 'left pane text' : 'RIGHT PANE TEXT');
    row.appendChild(text);
    grid.appendChild(row);
    wrapper.appendChild(grid);
    document.body.appendChild(wrapper);
    const rect = { left: index * 100, right: index * 100 + 100, top: 0, bottom: 50 };
    wrapper.getBoundingClientRect = () => rect as DOMRect;
    grid.getBoundingClientRect = () => rect as DOMRect;
    row.getBoundingClientRect = () => ({ ...rect, height: 50 }) as DOMRect;
    return { grid, row, text };
  });
  return panes;
}

let uninstall: (() => void) | null = null;
const browserCaret = document.caretRangeFromPoint;

afterEach(() => {
  uninstall?.();
  uninstall = null;
  document.body.innerHTML = '';
  document.caretRangeFromPoint = browserCaret;
  vi.restoreAllMocks();
});

describe('installSelectionContainment', () => {
  it('puts a drag that ran into the next pane back at the edge of the pane it started in', () => {
    const [left, right] = twoPanes();
    // The caret under a point: the left pane's text, one character per 5px.
    const caretAt = vi.fn((x: number) => {
      const range = document.createRange();
      const offset = Math.min(left.text.length, Math.floor(x / 5));
      range.setStart(x < 100 ? left.text : right.text, x < 100 ? offset : 3);
      return range;
    });
    document.caretRangeFromPoint = caretAt;
    uninstall = installSelectionContainment();

    left.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
    );
    expect(left.grid.classList.contains(SELECTION_ORIGIN)).toBe(true);
    expect(document.documentElement.hasAttribute(SELECTING_ATTR)).toBe(true);
    expect(right.grid.classList.contains(SELECTION_ORIGIN)).toBe(false);

    // The browser carried the selection into the right pane.
    document.getSelection()!.setBaseAndExtent(left.text, 2, right.text, 5);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 10 }));
    right.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 10 }),
    );

    const selection = document.getSelection()!;
    expect(selection.anchorNode).toBe(left.text);
    expect(selection.focusNode).toBe(left.text);
    expect(caretAt).toHaveBeenLastCalledWith(99.5, 10);
    expect(selection.toString()).toBe('ft pane text');
    expect(document.documentElement.hasAttribute(SELECTING_ATTR)).toBe(false);
    expect(left.grid.classList.contains(SELECTION_ORIGIN)).toBe(false);
  });

  it('ends the row when the point at the edge of the pane hits something else, as the divider there', () => {
    const [left, right] = twoPanes();
    const divider = document.createElement('div');
    document.body.appendChild(divider);
    document.caretRangeFromPoint = vi.fn(() => {
      const range = document.createRange();
      range.setStart(divider, 0);
      return range;
    });
    uninstall = installSelectionContainment();

    left.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
    );
    document.getSelection()!.setBaseAndExtent(left.text, 2, right.text, 5);
    right.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 10 }),
    );

    const selection = document.getSelection()!;
    expect(selection.focusNode).toBe(left.row);
    expect(selection.toString()).toBe('ft pane text');
  });

  it('moves an end the browser left at the start of the row when the pointer is past the edge', () => {
    const [left] = twoPanes();
    document.caretRangeFromPoint = vi.fn(() => null);
    uninstall = installSelectionContainment();

    left.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 10 }),
    );
    // Over an unselectable neighbour the browser falls back to the start of a row.
    document.getSelection()!.setBaseAndExtent(left.text, 0, left.row, 0);
    window.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 10 }),
    );

    expect(document.getSelection()!.toString()).toBe('left pane text');
  });

  it('leaves a selection that stays in its pane, and a drag outside any pane, alone', () => {
    const [left] = twoPanes();
    const caretAt = vi.fn(() => null);
    document.caretRangeFromPoint = caretAt;
    uninstall = installSelectionContainment();

    left.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
    );
    document.getSelection()!.setBaseAndExtent(left.text, 2, left.text, 6);
    left.text.parentElement!.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 30, clientY: 10 }),
    );
    expect(document.getSelection()!.toString()).toBe('ft p');
    expect(caretAt).not.toHaveBeenCalled();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(document.documentElement.hasAttribute(SELECTING_ATTR)).toBe(false);
  });

  it('leaves the selection alone for a Shift press on the chrome, which drags a pane', () => {
    const [left] = twoPanes();
    const header = document.createElement('div');
    document.body.appendChild(header);
    uninstall = installSelectionContainment();
    document.getSelection()!.setBaseAndExtent(left.text, 5, left.text, 9);

    const shifted = { bubbles: true, button: 0, shiftKey: true, clientX: 90, clientY: -5 };
    header.dispatchEvent(new MouseEvent('pointerdown', shifted));
    expect(document.documentElement.hasAttribute(SELECTING_ATTR)).toBe(false);
    window.dispatchEvent(new MouseEvent('pointerup', shifted));

    expect(document.getSelection()!.toString()).toBe('pane');
  });
});
