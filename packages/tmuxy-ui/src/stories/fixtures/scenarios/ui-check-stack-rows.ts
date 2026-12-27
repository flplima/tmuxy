import type { Scenario } from '../scenario';

/**
 * A stack's rows added and closed, at 80 x 24 for the UI checks: three rows
 * (`%0` and `%1` folded, `%2` open, each added under the last by
 * `tmuxy-stack`, the alias `prefix p s` runs), and a fourth row `%3` added
 * the same way, the keyboard on it and `%2` folded into the nearest card.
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
  ],
};
export default scenario;
