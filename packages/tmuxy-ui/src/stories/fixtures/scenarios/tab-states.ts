import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';

const newTab = toTmuxCommand(TmuxOp.NewWindow());

/**
 * Four tabs, each its own pane: `main` (@0, active), `logs` (@1), `build`
 * (@2) declaring itself working and `tests` (@3) failing, the way
 * `tmuxy pane state` sets it; then with `logs` closed.
 */
const scenario: Scenario = {
  steps: [
    {
      state: 'states',
      run: [
        'rename-window main',
        newTab,
        'rename-window logs',
        newTab,
        'rename-window build',
        newTab,
        'rename-window tests',
        'select-window -t @0',
        'set-option -p -t %2 @tmuxy-pane-state working',
        'set-option -p -t %3 @tmuxy-pane-state error',
      ],
    },
    { state: 'logs-closed', run: ['kill-window -t @1'] },
  ],
};
export default scenario;
