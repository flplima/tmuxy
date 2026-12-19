import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

const p1 = PaneId.make('%1');
const typed = (command: string) => [`send-keys -t %0 -l '${command}'`, 'send-keys -t %0 Enter'];

/**
 * A centred float holding a group of three panes, at 80 x 24: `tmuxy pane
 * float` opens `%1`, two members are added to its group, and `%1` is shown
 * first so two parked members trail to the right edge of the float.
 */
const scenario: Scenario = {
  cols: 80,
  rows: 24,
  steps: [
    { state: 'one' },
    { state: 'float', run: typed('tmuxy pane float --width 60 --height 12'), waitFor: '%1' },
    {
      state: 'grouped',
      run: [
        toTmuxCommand(TmuxOp.GroupAdd({ pane: { paneId: p1, width: 60, height: 12 } })),
        toTmuxCommand(TmuxOp.GroupAdd({ pane: { paneId: p1, width: 60, height: 12 } })),
        toTmuxCommand(TmuxOp.GroupSwitch({ clickedPaneId: p1, visiblePaneId: null })),
      ],
    },
  ],
};
export default scenario;
