import { describe, expect, it } from 'vitest';
import { layoutMotionProps, lookClasses, lookStyle, withLook, withLooks } from '../paneLook';
import { gridExtent, isCollapsedPane, paneBox } from '../paneGeometry';
import { PaneId, WindowId } from '../ids';

const pane = (id: string, x = 0, y = 1, width = 40, height = 10) => ({
  tmuxId: PaneId.make(id),
  windowId: WindowId.make('@0'),
  x,
  y,
  width,
  height,
});

describe('withLook', () => {
  it('draws a pane in its own box, columns and rows, wherever tmux has it', () => {
    const shown = withLook(pane('%0'), { box: { x: 50, y: 2.5, width: 20, height: 1.5 } });
    expect(paneBox(shown, 10, 20)).toEqual({ left: 495, top: 50, width: 210, height: 30 });
    expect(gridExtent([shown], null, { cols: 0, rows: 0 })).toEqual({ cols: 70, rows: 4 });
    // Still ten lines in tmux: its terminal is drawn, not its header alone.
    expect(isCollapsedPane(shown)).toBe(false);
  });

  it('moves a pane that keeps its size, which is then drawn as any pane is', () => {
    const shown = withLook(pane('%0', 0, 9), { at: { x: 0, y: 3 } });
    expect(shown).toEqual(pane('%0', 0, 3));
  });

  it('leaves a pane where tmux has it when only its strength changes', () => {
    const own = pane('%0', 0, 9);
    const shown = withLook(own, { opacity: 0.5 });
    expect(paneBox(shown, 10, 20)).toEqual(paneBox(own, 10, 20));
    expect(lookStyle(shown.look!, 24)).toEqual({ '--look-opacity': 0.5 });
  });

  it('keeps the same object for the same look, and makes another for a new one', () => {
    const own = pane('%0');
    const box = { x: 0, y: 0, width: 40, height: 2 };
    const first = withLook(own, { box, inset: { left: 12 } });
    expect(withLook(own, { box: { ...box }, inset: { left: 12 } })).toBe(first);
    expect(withLook(own, { box, inset: { left: 24 } })).not.toBe(first);
    expect(withLook(own, { at: { x: 0, y: 1 } })).toBe(own);
  });

  it('leaves the panes a layout says nothing of as they are', () => {
    const panes = [pane('%0'), pane('%1', 41)];
    const shown = withLooks(panes, new Map([[PaneId.make('%1'), { opacity: 0.5 }]]));
    expect(shown[0]).toBe(panes[0]);
    expect(withLooks(panes, null)).toBe(panes);
  });
});

describe('lookClasses and lookStyle', () => {
  it('say the class, the edge of a card thinner than its header, and the inset of each side given', () => {
    const box = { x: 0, y: 0, width: 40, height: 0.5 };
    expect(lookClasses({ box, className: 'mine' })).toEqual([
      'pane-look',
      'pane-look-edge',
      'mine',
    ]);
    expect(lookClasses({ box: { ...box, height: 1 } })).toEqual(['pane-look']);
    expect(lookStyle({ inset: { right: 12 } }, 24)).toEqual({ '--look-right': '12px' });
  });
});

describe('layoutMotionProps', () => {
  it('puts the clock a layout asks for on the pane area, and nothing without one', () => {
    expect(layoutMotionProps({ ms: 220, curve: 'ease-out' })).toEqual({
      className: ' pane-layout-own-motion',
      style: { '--layout-motion': '220ms ease-out' },
    });
    expect(layoutMotionProps(undefined)).toEqual({ className: '', style: undefined });
  });
});
