/**
 * A layout's name and a window tag's value are plain words when the app
 * writes them, and whatever the caller typed when `tmuxy ui run` or an item's
 * `args` does: text holding tmux syntax must reach tmux as one word.
 */

import { describe, it, expect } from 'vitest';
import { TmuxOp, toTmuxCommand } from '../commands';
import { wid } from '../../test/wire';

describe('a word that came from outside the app', () => {
  it('spells a preset layout and a count as the app always has', () => {
    expect(toTmuxCommand(TmuxOp.SelectLayout({ layout: 'main-vertical' }))).toBe(
      'select-layout main-vertical',
    );
    expect(
      toTmuxCommand(TmuxOp.SetWindowTag({ windowId: wid('@2'), tag: 'sidebar-cols', value: '40' })),
    ).toBe('set-option -w -t @2 @tmuxy-sidebar-cols 40');
  });

  it('gives tmux a layout that holds a second command as one operand, to refuse', () => {
    expect(toTmuxCommand(TmuxOp.SelectLayout({ layout: 'tiled ; run-shell "touch /tmp/x"' }))).toBe(
      `select-layout -- 'tiled ; run-shell "touch /tmp/x"'`,
    );
    expect(toTmuxCommand(TmuxOp.SelectLayout({ layout: '-t %1' }))).toBe(
      "select-layout -- '-t %1'",
    );
  });

  it("quotes a window tag's value that is more than a word", () => {
    expect(
      toTmuxCommand(
        TmuxOp.SetWindowTag({
          windowId: wid('@2'),
          tag: 'sidebar-panel',
          value: 'x ; kill-server',
        }),
      ),
    ).toBe("set-option -w -t @2 @tmuxy-sidebar-panel 'x ; kill-server'");
  });
});
