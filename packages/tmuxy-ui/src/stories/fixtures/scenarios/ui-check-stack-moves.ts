import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

/** The row holding `pane` moved before the row now at `slot`, as a card's drag releases it. */
const move = (pane: string, slot: number) =>
  toTmuxCommand(TmuxOp.LayoutDrop({ paneId: PaneId.make(pane), place: slot }));

/**
 * A stack's rows moved among its cards, at 80 x 24 for the UI checks: four
 * rows (`%0` to `%2` folded, `%3` open, each added under the last by
 * `tmuxy-stack`, the alias `prefix p s` runs); the nearest card `%2` moved
 * up between `%0` and `%1`; `%1` split beside itself (`%4`, the keyboard
 * staying on `%3`), so the nearest card is a row of two; and that row moved
 * up by its right half, between `%0` and `%2`. The moves are the core's
 * (`layout::row_move`), as a drag's release sends them.
 */
const scenario: Scenario = {
  cols: 80,
  rows: 24,
  steps: [
    {
      state: 'four',
      run: [
        [
          'tmuxy-stack',
          'tmuxy-stack',
          'tmuxy-stack',
          "send-keys -l 'echo ZZ_FOUR_ZZ'",
          'send-keys Enter',
        ].join(' \\; '),
      ],
      waitFor: 'ZZ_FOUR_ZZ',
    },
    { state: 'card-moved', run: [move('%2', 1)] },
    { state: 'row-made', run: ['split-window -d -h -t %1'] },
    { state: 'row-moved', run: [move('%4', 1)] },
  ],
};
export default scenario;
