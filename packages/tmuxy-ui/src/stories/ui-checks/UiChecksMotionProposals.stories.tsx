/**
 * The `Proposed pane motions` section of the `Every motion` page, in
 * stories: each proposal's two demos (the app today on the left, the mock on the right) are
 * held to the steps the page lists for them, and to each other: they play
 * the same number of steps, each pair of steps in one slot, and start their
 * passes together. Played, each pass ends as it began. Nothing here is
 * compared with the app: the mocks play the proposals, the app does not yet.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { livePlayers, type LoopPlayer } from './motionLoop';
import { checkCycle, checkPlayback, setPlayback } from './loopCheck';
import { MotionProposals } from './MotionProposals';
import { PROPOSALS } from './motionsProposed';
import { stepMs, type StepInfo } from './motionEntry';
import { wholeMockOff } from './mockStages';
import { pairsSideBySide, pointersOff, widthsOff } from './pointerCheck';

const meta: Meta = {
  title: 'UI checks/Motion proposals',
  render: () => (
    <div style={{ background: '#fff', color: '#111', padding: 16, font: '14px sans-serif' }}>
      <MotionProposals />
    </div>
  ),
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

const DEMO_COUNT = PROPOSALS.length * 2;
const written = (steps: StepInfo[]) => steps.map((s) => `${s.label} ${stepMs(s)}`).join('|');

/** What each figure says its loop plays, against the steps the page lists for that side. */
function stepsOff(canvas: HTMLElement): string[] {
  return PROPOSALS.flatMap((p) => [
    ...(p.now.length === p.proposed.length
      ? []
      : [`${p.name}: ${p.now.length} steps now, ${p.proposed.length} proposed`]),
    ...(
      [
        ['now', p.now],
        ['proposed', p.proposed],
      ] as const
    ).flatMap(([side, steps]) => {
      const built = canvas
        .querySelector(`[data-motion-demo="${p.id}-${side}"]`)
        ?.getAttribute('data-steps');
      const listed = written(steps);
      return built === listed ? [] : [`${p.name}, ${side}: plays "${built}", lists "${listed}"`];
    }),
  ]);
}

/**
 * Every proposal's two demos built, each figure playing the steps it lists,
 * side by side and each under half the page, and each pointer (the group
 * drags') moving in its pass and ending where it began.
 */
export const ProposalDemos: Story = {
  tags: ['reduced-motion'],
  play: async ({ canvasElement }) => {
    const built = () =>
      canvasElement.querySelectorAll('[data-motion-demo^="proposal-"][data-steps]');
    await waitFor(() => expect(built().length).toBe(DEMO_COUNT), { timeout: 10000 });
    await waitFor(() => expect(livePlayers.size).toBe(DEMO_COUNT));
    const off = [
      ...stepsOff(canvasElement),
      ...wholeMockOff(canvasElement),
      ...pairsSideBySide(canvasElement),
      ...widthsOff(canvasElement),
      ...pointersOff(canvasElement, livePlayers),
    ];
    livePlayers.forEach((p) => p.showEnd());
    expect(off, off.join('\n')).toEqual([]);
    expect(
      canvasElement.querySelector('[data-motion-proposals]')?.textContent,
      'the section says the mocks are ahead of the app',
    ).toContain('The mocks already move this way; the app does not yet.');
  },
};

/** Where a loop's steps start in its pass, holds left out. */
const starts = (p: LoopPlayer) =>
  p.segments
    .filter((s) => !s.hold)
    .map((s) => s.start)
    .join(',');

/** Each pair against itself: one pass length, its steps starting together, its clocks within a frame. */
function pairsOff(players: LoopPlayer[]): string[] {
  return PROPOSALS.flatMap((p) => {
    const [now, proposed] = ['now', 'proposed'].map((side) =>
      players.find((pl) => pl.name.endsWith(`, ${side}`) && pl.owner?.closest(`#${p.id}`)),
    );
    if (!now || !proposed) return [`${p.name}: a demo has no loop`];
    return [
      ...(now.passMs === proposed.passMs
        ? []
        : [`${p.name}: a pass is ${now.passMs}ms now, ${proposed.passMs}ms proposed`]),
      ...(starts(now) === starts(proposed)
        ? []
        : [`${p.name}: steps start at ${starts(now)} now, ${starts(proposed)} proposed`]),
      ...(Math.abs(now.clock - proposed.clock) <= 17
        ? []
        : [`${p.name}: the clocks are ${now.clock}ms and ${proposed.clock}ms`]),
    ];
  });
}

/**
 * The section playing: the pairs in step, each pass ending as it began with
 * its holds still and its steps moving (`checkCycle`, by seeking), the
 * toolbar's Pause and Speed driving every demo, then every demo paused where
 * its first motion ends for axe.
 */
export const ProposalsPlay: Story = {
  tags: ['nightly'],
  play: async ({ canvasElement }) => {
    const stages = () => [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[data-motion-demo^="proposal-"][data-steps] [role=img]',
      ),
    ];
    await waitFor(() => expect(stages().length).toBe(DEMO_COUNT), { timeout: 10000 });
    await waitFor(() => expect(livePlayers.size).toBe(DEMO_COUNT));
    const players = [...livePlayers];
    const paired = pairsOff(players);
    expect(paired, paired.join('\n')).toEqual([]);
    await setPlayback({ paused: true, speed: 1 });
    const off = players.flatMap((p) => checkCycle(p));
    expect(off, off.join('\n')).toEqual([]);
    await setPlayback({ paused: false, speed: 1 });
    await checkPlayback(players, stages());
    livePlayers.forEach((p) => p.showEnd());
  },
};
