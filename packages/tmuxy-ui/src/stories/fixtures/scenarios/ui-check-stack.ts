import { atSize, type Scenario } from '../scenario';
import scenario from './stack-rows';

/**
 * `count` rows added to the stack under the active pane (`tmuxy-stack`, the
 * alias `prefix p s` runs), then a line printed in the last one: `run-shell`
 * holds the rest of the list until the script is done, so the line is proof
 * the rows are up.
 */
const addRows = (count: number, marker: string): string =>
  [
    ...Array.from({ length: count }, () => 'tmuxy-stack'),
    `send-keys -l 'echo ${marker}'`,
    'send-keys Enter',
  ].join(' \\; ');

const base = atSize(scenario, 80, 24);

/**
 * `stack-rows` at 80 x 24 for the UI checks, then the stack again with three
 * and five rows folded over the open one: tmux's window taller than the
 * client by two lines for every folded row past the first, which the app
 * draws in the two-row fold area.
 */
const uiCheckStack: Scenario = {
  ...base,
  steps: [
    ...base.steps,
    {
      state: 'three-folded',
      run: ['tmuxy-stack-toggle', addRows(2, 'ZZ_THREE_ZZ')],
      waitFor: 'ZZ_THREE_ZZ',
    },
    {
      state: 'five-folded',
      run: [addRows(2, 'ZZ_FIVE_ZZ')],
      waitFor: 'ZZ_FIVE_ZZ',
    },
  ],
};
export default uiCheckStack;
