import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../app/context';
import { selectPhoneRows } from '../layout';
import { modelPane } from '../../../test/model';
import { pid, wid } from '../../../test/wire';

/** An upright phone that asked for 42 rows, on a tab whose two panes end at row `rows`. */
const phone = (rows: number, over = {}) => ({
  ...createInitialContext(),
  phoneLayout: true,
  targetRows: 42,
  activeWindowId: wid('@1'),
  panes: [
    modelPane(pid('%1'), wid('@1'), { y: 1, width: 80, height: 1 }),
    modelPane(pid('%2'), wid('@1'), { y: 3, width: 80, height: rows - 3 }),
    modelPane(pid('%3'), wid('@2'), { width: 80, height: 60 }),
  ],
  ...over,
});

describe('the rows a phone draws its terminal at', () => {
  it('are the ones tmux gave the tab, when a fixed size or a smaller client gives fewer', () => {
    expect(selectPhoneRows(phone(24))).toBe(24);
  });

  it('are never more than the phone asked for, so the bottom sheet keeps its room', () => {
    expect(selectPhoneRows(phone(60))).toBe(42);
  });

  it('are the ones asked for before tmux has said anything', () => {
    expect(selectPhoneRows(phone(24, { panes: [], totalHeight: 0 }))).toBe(42);
  });

  it('are the 24 the cell is cut for, held sideways', () => {
    expect(selectPhoneRows(phone(42, { phoneLandscape: true }))).toBe(24);
  });
});
