import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

/** `echo <marker>` typed into `pane` and run, leaving the marker on its screen. */
const mark = (pane: string, marker: string) => [
  `send-keys -t ${pane} -l 'echo ${marker}'`,
  `send-keys -t ${pane} Enter`,
];

/**
 * Three panes across over one, each with a marker line: `%0` split below for
 * `%1`, then `%0` split beside twice for `%2` and `%3`, `%3` current. Smaller
 * than the default, so a padded grid still fits the story's frame.
 */
const scenario: Scenario = {
  cols: 110,
  rows: 26,
  steps: [
    {
      state: 'three-over-one',
      run: [
        ...mark('%0', 'ZZ_PAD_A_ZZ'),
        toTmuxCommand(TmuxOp.Split({ direction: 'horizontal' })),
        ...mark('%1', 'ZZ_PAD_D_ZZ'),
        toTmuxCommand(TmuxOp.SelectPane({ paneId: PaneId.make('%0') })),
        toTmuxCommand(TmuxOp.Split({ direction: 'vertical' })),
        ...mark('%2', 'ZZ_PAD_B_ZZ'),
        toTmuxCommand(TmuxOp.Split({ direction: 'vertical' })),
        ...mark('%3', 'ZZ_PAD_C_ZZ'),
      ],
      waitFor: 'ZZ_PAD_C_ZZ',
    },
  ],
};
export default scenario;
