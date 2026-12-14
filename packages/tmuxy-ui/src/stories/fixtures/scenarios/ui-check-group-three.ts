import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

const [p0, p2, p3] = ['%0', '%2', '%3'].map((id) => PaneId.make(id));

/**
 * A group of three beside a plain pane, at 80 x 24: `%0` split side by side
 * (`%1` right), `%0` split twice more, and the two new panes joined to `%0`'s
 * group as a Shift drop makes it, so `%0` shows with `%2` and `%3` parked,
 * the keyboard in it.
 */
const scenario: Scenario = {
  cols: 80,
  rows: 24,
  steps: [
    {
      state: 'split',
      run: [
        toTmuxCommand(TmuxOp.Split({ direction: 'vertical' })),
        toTmuxCommand(TmuxOp.SelectPane({ paneId: p0 })),
        toTmuxCommand(TmuxOp.Split({ direction: 'horizontal' })),
        toTmuxCommand(TmuxOp.Split({ direction: 'horizontal' })),
      ],
    },
    {
      state: 'grouped',
      run: [
        toTmuxCommand(TmuxOp.GroupJoin({ paneId: p2, anchorPaneId: p0, index: 1 })),
        toTmuxCommand(TmuxOp.GroupJoin({ paneId: p3, anchorPaneId: p0, index: 2 })),
        toTmuxCommand(TmuxOp.SelectPane({ paneId: p0 })),
      ],
    },
  ],
};
export default scenario;
