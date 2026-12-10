import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

const [p0, p1] = [PaneId.make('%0'), PaneId.make('%1')];

/**
 * Two panes side by side at 80 x 24 (`%1` right and active); `%1` joined to
 * `%0`'s group as a Shift drop makes it (`%0` shown); the group switched to
 * `%1` and back; and the parked `%1` taken out again beside `%0`, on its
 * right, as a Shift drag out of its tab does.
 */
const scenario: Scenario = {
  cols: 80,
  rows: 24,
  steps: [
    { state: 'two', run: [toTmuxCommand(TmuxOp.Split({ direction: 'vertical' }))] },
    {
      state: 'grouped',
      run: [toTmuxCommand(TmuxOp.GroupJoin({ paneId: p1, anchorPaneId: p0, index: 1 }))],
    },
    {
      state: 'grouped-shows-1',
      run: [toTmuxCommand(TmuxOp.GroupSwitch({ clickedPaneId: p1, visiblePaneId: p0 }))],
    },
    {
      state: 'grouped-shows-0',
      run: [toTmuxCommand(TmuxOp.GroupSwitch({ clickedPaneId: p0, visiblePaneId: p1 }))],
    },
    {
      state: 'left',
      run: [
        toTmuxCommand(
          TmuxOp.GroupLeave({ paneId: p1, to: { kind: 'beside', target: p0, side: 'right' } }),
        ),
      ],
    },
  ],
};
export default scenario;
