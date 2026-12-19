/**
 * UI checks: the plain mock of the design (`UiMock`) on the left, the app on
 * the right, both from one recorded state at 80 x 24, on a theme face. Each
 * play function compares what the two draw (`drawnCompare.ts`,
 * `textCompare.ts`): every pane's card, header, title, close, text and
 * cursor, every tab, every top bar button and the status line, within 1px of
 * each other relative to their own frames, their paint, and every piece of
 * text's font, colour and strength. Under the story probe it also compares
 * their pixels (`pixelCompare.ts`), against a budget per story.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { asFixture, type Fixture } from '../fixtures/FixtureAdapter';
import split from '../fixtures/gen/ui-check-split.json';
import threeOverOne from '../fixtures/gen/ui-check-three-over-one.json';
import threeTabs from '../fixtures/gen/ui-check-three-tabs.json';
import stack from '../fixtures/gen/ui-check-stack.json';
import { sceneFromFixture } from './mockScene';
import { compareDrawn, describeMismatches, type Mismatch } from './drawnCompare';
import { CHANNEL_TOLERANCE, differingShare } from './pixelCompare';
import { UiCheckFrame } from './UiCheckFrame';
import { applyTheme, transitionsSettled, uiCheckRoots, type Theme } from './uiCheckSteps';

type Args = { fixture: Fixture; start: string };

const meta: Meta<Args> = {
  title: 'UI checks/Static',
  render: ({ fixture, start }) => (
    <UiCheckFrame fixture={fixture} start={start} scene={sceneFromFixture(fixture, start)} />
  ),
  parameters: {
    layout: 'fullscreen',
    docs: {
      story: { inline: false, iframeHeight: 800 },
      description: {
        component:
          "The plain HTML/CSS mock of the design on the left, the app on the right, from one recorded state of 80 columns by 24 rows, both scaled by one factor to fit the canvas width. The mock draws the recorded cells in their own colours and weights, the cursor, and the status line with its bold keys and dimmed brackets, in the fonts and sizes the app uses. The play function compares what each draws: boxes within 1px of the unscaled layout relative to each frame; the paint of every pane, header, tab, top bar button and the status line; every piece of text (tab number and title, pane icon, title and close, each run of terminal text, each status line piece) by font family, size, weight, line-height, letter-spacing, colour and opacity; and the cursor's cell and colour. Under the story probe it also counts the pixels that differ between the two frames and holds the share to a budget per story that may only go down.",
      },
    },
  },
};
export default meta;
type Story = StoryObj<Args>;

const SPLIT = { fixture: asFixture(split), start: 'split' };
const THREE_OVER_ONE = { fixture: asFixture(threeOverOne), start: 'three-over-one' };
const THREE_TABS = { fixture: asFixture(threeTabs), start: 'charlie-active' };
// A stack whose tmux window is taller than the screen, its folded rows drawn in the two-row fold area.
const STACK_THREE = { fixture: asFixture(stack), start: 'three-folded' };
const STACK_FIVE = { fixture: asFixture(stack), start: 'five-folded' };

/**
 * The share of the frames' pixels each story's mock and app may differ by
 * (`pixelCompare.ts`), at the probe's 1280 by 800 and one device pixel per
 * CSS pixel. A ratchet with headroom: set a budget at measured + at least 25%
 * margin so runner antialiasing does not flake, and lower it when the mock
 * comes closer. Never raise a budget to let a real visual difference in; fix
 * the mock, or the app when the app is wrong. What is left is the cursor's
 * and a few edges' antialiasing, drawn on different layers by the two.
 */
const PIXEL_BUDGET = {
  DefaultDark: 0.0001,
  GruvboxDark: 0.0001,
  DraculaDark: 0.0001,
  CharmmyLightThreeOverOne: 0.0003,
  LisaLightThreeOverOne: 0.0003,
  DefaultDarkThreeTabs: 0.0001,
  DefaultDarkStackThree: 0.0001,
  DefaultDarkStackFive: 0.0001,
} as const;

/** Where a screenshot is lent (the story probe), the pixels too. */
async function holdPixels(roots: Awaited<ReturnType<typeof uiCheckRoots>>, budget: number) {
  const share = await differingShare(roots);
  if (share === null) return;
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  expect(
    share,
    `the mock and the app differ on ${pct(share)} of their pixels (a channel off by more than ${CHANNEL_TOLERANCE}), over the budget of ${pct(budget)}`,
  ).toBeLessThanOrEqual(budget);
}

function check(theme: Theme, mode: 'dark' | 'light', args: Args, budget: number): Story {
  return {
    args,
    play: async ({ canvasElement }) => {
      const roots = await uiCheckRoots(canvasElement);
      await applyTheme(theme, mode);
      const ids = sceneFromFixture(args.fixture, args.start).panes.map((p) => p.id);
      // The face's font arrives after its sheet, and the app and the mock
      // each measure their cell again when it does: compare until both have.
      let last: Mismatch[] = [];
      await waitFor(
        () => {
          last = compareDrawn(roots, ids);
          expect(last.length).toBe(0);
        },
        { timeout: 8000, interval: 100 },
      ).catch(() => {
        throw new Error(`the app does not draw what the mock does:\n${describeMismatches(last)}`);
      });
      await transitionsSettled();
      const settled = compareDrawn(roots, ids);
      expect(settled, describeMismatches(settled)).toEqual([]);
      await holdPixels(roots, budget);
    },
  };
}

export const DefaultDark = check('default', 'dark', SPLIT, PIXEL_BUDGET.DefaultDark);
export const GruvboxDark = check('gruvbox', 'dark', SPLIT, PIXEL_BUDGET.GruvboxDark);
export const DraculaDark = check('dracula', 'dark', SPLIT, PIXEL_BUDGET.DraculaDark);
export const CharmmyLightThreeOverOne = check(
  'charmmy',
  'light',
  THREE_OVER_ONE,
  PIXEL_BUDGET.CharmmyLightThreeOverOne,
);
export const LisaLightThreeOverOne = check(
  'lisa',
  'light',
  THREE_OVER_ONE,
  PIXEL_BUDGET.LisaLightThreeOverOne,
);
export const DefaultDarkThreeTabs = check(
  'default',
  'dark',
  THREE_TABS,
  PIXEL_BUDGET.DefaultDarkThreeTabs,
);
export const DefaultDarkStackThree = check(
  'default',
  'dark',
  STACK_THREE,
  PIXEL_BUDGET.DefaultDarkStackThree,
);
export const DefaultDarkStackFive = check(
  'default',
  'dark',
  STACK_FIVE,
  PIXEL_BUDGET.DefaultDarkStackFive,
);
