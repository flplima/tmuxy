/**
 * UI checks: the plain mock of the design (`UiMock`) beside the app, both
 * from one recorded state, on a theme face. Each play function compares what
 * the two draw (`drawnCompare.ts`): every pane's card, header, title, close
 * and text box, every tab, the status line, within 1px of each other relative
 * to their own frames, and the paint of the header, title, outline, header
 * bottom line, tab and status line.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { asFixture, type Fixture } from '../fixtures/FixtureAdapter';
import themeFaceSplit from '../fixtures/gen/theme-face-split.json';
import panePadding from '../fixtures/gen/pane-padding.json';
import threeTabs from '../fixtures/gen/three-tabs.json';
import { sceneFromFixture } from './mockScene';
import { compareDrawn, describeMismatches, type Mismatch } from './drawnCompare';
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
      story: { inline: false, iframeHeight: 1700 },
      description: {
        component:
          'The app above, the plain HTML/CSS mock of the design below, from one recorded state. The play function compares what each draws: boxes within 1px relative to each frame, and the paint of the header, title, outline, header bottom line, tab and status line.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<Args>;

const SPLIT = { fixture: asFixture(themeFaceSplit), start: 'split' };
const THREE_OVER_ONE = { fixture: asFixture(panePadding), start: 'three-over-one' };
const THREE_TABS = { fixture: asFixture(threeTabs), start: 'charlie-active' };

function check(theme: Theme, mode: 'dark' | 'light', args: Args): Story {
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
    },
  };
}

export const DefaultDark = check('default', 'dark', SPLIT);
export const GruvboxDark = check('gruvbox', 'dark', SPLIT);
export const DraculaDark = check('dracula', 'dark', SPLIT);
export const CharmmyLightThreeOverOne = check('charmmy', 'light', THREE_OVER_ONE);
export const LisaLightThreeOverOne = check('lisa', 'light', THREE_OVER_ONE);
export const DefaultDarkThreeTabs = check('default', 'dark', THREE_TABS);
