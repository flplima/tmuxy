/**
 * Input & Interaction E2E Tests (a mouse selection stays in its pane)
 */

const { describeE2E } = require('./helpers');
const { dragStaysInItsPane, dragStaysInItsFloat } = require('./helpers/selection-panes');

describeE2E('A mouse selection stays in its pane', {}, (ctx) => {
  test(
    'a drag that runs into the next pane highlights and copies only the pane it started in, either way',
    () => dragStaysInItsPane(ctx),
    120000,
  );

  test(
    'text in a float is selected and copied by a drag, a drag that leaves the float stops at its edge, and the float keeps the keyboard',
    () => dragStaysInItsFloat(ctx),
    120000,
  );
});
