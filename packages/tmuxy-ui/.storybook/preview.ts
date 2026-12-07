import type { Preview } from '@storybook/react-vite';
import '../src/styles.css';
import '../src/fonts/nerd-font.css';
import { addons } from 'storybook/preview-api';
import { GLOBALS_UPDATED, SET_GLOBALS } from 'storybook/internal/core-events';
import { forgetPhoneSplitPref } from '../src/infra/prefs';
import { PLAYBACK_GLOBALS, playbackFromGlobals } from '../src/stories/ui-checks/motionPlayback';

// The motion mocks' Pause and Speed (manager.ts draws them in the toolbar) reach
// every looping mock in the preview through one store, on a docs page as in a
// story: the preview hears every globals change on its channel.
const channel = addons.getChannel();
const takeGlobals = ({ globals }: { globals: Record<string, unknown> }) =>
  playbackFromGlobals(globals);
channel.on(SET_GLOBALS, takeGlobals);
channel.on(GLOBALS_UPDATED, takeGlobals);

const preview: Preview = {
  // Toolbar: show the raw tmux TUI (the v86 guest's VGA console, drawn by tmux
  // itself) next to or over the tmuxy rendering. Honoured by stories on the
  // shared v86 engine via `withTmuxView` (src/stories/tmuxView.tsx).
  globalTypes: {
    tmuxView: {
      description: 'Raw tmux TUI beside/over the tmuxy rendering (v86 stories)',
      toolbar: {
        title: 'tmux view',
        icon: 'sidebyside',
        dynamicTitle: true,
        items: [
          { value: 'off', title: 'tmux view: off' },
          { value: 'side', title: 'tmux view: side by side' },
          { value: 'overlay', title: 'tmux view: overlay' },
        ],
      },
    },
    // Drawn by manager.ts as Pause and Speed buttons on the UI checks motion
    // pages only; every other story ignores them.
    motionPaused: { description: 'Pause every looping motion mock' },
    motionSpeed: { description: 'Speed of every looping motion mock: 0.25, 0.5 or 1' },
  },
  // Default the v86 (Scenarios/Application) stories to side-by-side: tmuxy on
  // the left, the raw tmux VGA console on the right.
  initialGlobals: { tmuxView: 'side', ...PLAYBACK_GLOBALS },
  // Every story starts from the phone's default split: a zoom or a fold one
  // story left in this browser's storage is not the next one's.
  loaders: [
    () => {
      forgetPhoneSplitPref();
      return {};
    },
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    backgrounds: {
      default: 'tmuxy',
      values: [
        { name: 'tmuxy', value: '#0f0f12' },
        { name: 'light', value: '#f5f5f5' },
      ],
    },
    layout: 'fullscreen',
  },
};

export default preview;
