import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

const pane = (id: string) => PaneId.make(id);

/**
 * A stack's rows added, closed, dragged out and back, at 80 x 24 for the UI
 * checks: three rows (`%0` and `%1` folded, `%2` open, each added under the
 * last by `tmuxy-stack`, the alias `prefix p s` runs); a fourth row `%3`
 * added the same way, the keyboard on it and `%2` folded into the nearest
 * card; the card `%2` taken out beside `%3` on its right half, as a Shift
 * drag's release sends it; and `%2` folded back in before the open row,
 * the stack as it was. The leave and the join are the core's
 * (`layout::stack_shift`).
 */
const scenario: Scenario = {
  cols: 80,
  rows: 24,
  steps: [
    {
      state: 'three',
      run: [
        ['tmuxy-stack', 'tmuxy-stack', "send-keys -l 'echo ZZ_THREE_ZZ'", 'send-keys Enter'].join(
          ' ; ',
        ),
      ],
      waitFor: 'ZZ_THREE_ZZ',
    },
    { state: 'four', run: ['tmuxy-stack'] },
    {
      state: 'left',
      run: [
        toTmuxCommand(
          TmuxOp.StackLeave({ paneId: pane('%2'), targetId: pane('%3'), side: 'right' }),
        ),
      ],
    },
    { state: 'back', run: [toTmuxCommand(TmuxOp.StackJoin({ paneId: pane('%2'), slot: 2 }))] },
  ],
};
export default scenario;
