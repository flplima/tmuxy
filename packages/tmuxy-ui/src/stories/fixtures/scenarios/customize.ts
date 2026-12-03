import type { Scenario } from '../scenario';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { WIDGET_MARKER } from '../../../domain/tmuxyConstants.gen';

/**
 * One pane, then View > Customize…: the Customize widget in a tab of its own,
 * named Customize, as the app opens it.
 */
const scenario: Scenario = {
  steps: [
    { state: 'closed' },
    {
      state: 'open',
      run: [toTmuxCommand(TmuxOp.OpenCustomize({ splitFrom: null }))],
      waitFor: `${WIDGET_MARKER}customize`,
    },
  ],
};
export default scenario;
