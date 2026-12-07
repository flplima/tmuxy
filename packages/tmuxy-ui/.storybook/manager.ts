import { createElement as h, Fragment } from 'react';
import { addons, types, useGlobals } from 'storybook/manager-api';
import { Separator, ToggleButton } from 'storybook/internal/components';
import { PLAYBACK_GLOBALS, SPEEDS } from '../src/stories/ui-checks/motionPlayback';

// Pause and Speed for the motion mocks, in Storybook's own toolbar: one setting
// for every looping mock on the page, the `Every motion` docs page as much as a
// `UI checks/Motion` story. They write the `motionPaused` and `motionSpeed`
// globals; preview.ts hands those to the mocks.
const ADDON = 'tmuxy/motion-playback';
const MOTION_PAGES = 'ui-checks-motion--';

function MotionPlayback() {
  const [globals, updateGlobals] = useGlobals();
  const paused = (globals.motionPaused ?? PLAYBACK_GLOBALS.motionPaused) === true;
  const speed = String(globals.motionSpeed ?? PLAYBACK_GLOBALS.motionSpeed);
  return h(
    Fragment,
    null,
    h(Separator, null),
    h(
      ToggleButton,
      {
        key: 'pause',
        padding: 'small',
        variant: 'ghost',
        pressed: paused,
        ariaLabel: false,
        tooltip: paused ? 'Play every motion mock' : 'Pause every motion mock',
        onClick: () => updateGlobals({ motionPaused: !paused }),
      },
      paused ? '▶ Play' : '❚❚ Pause',
    ),
    ...SPEEDS.map((s) =>
      h(
        ToggleButton,
        {
          key: s,
          padding: 'small',
          variant: 'ghost',
          pressed: speed === String(s),
          ariaLabel: `Speed ${s}x`,
          tooltip: `Every motion mock at ${s}x`,
          onClick: () => updateGlobals({ motionSpeed: String(s) }),
        },
        `${s}x`,
      ),
    ),
  );
}

addons.register(ADDON, () => {
  addons.add(ADDON, {
    title: 'Motion playback',
    type: types.TOOL,
    match: ({ storyId, tabId }) => !tabId && !!storyId?.startsWith(MOTION_PAGES),
    render: () => h(MotionPlayback),
  });
});
