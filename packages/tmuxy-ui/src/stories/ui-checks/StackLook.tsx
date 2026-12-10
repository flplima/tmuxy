/**
 * The proposed look of a stack, on the `Every motion` page: a still mock of a
 * tab whose four rows are stacked, three folded to their headers above the
 * open one, each drawn a step further back (`mockStack.ts`, `aheadLook.css`).
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import stack from '../fixtures/gen/ui-check-stack.json';
import { useGridBox } from '../gridBox';
import { useFitZoom } from './fitZoom';
import { sceneFromFixture } from './mockScene';
import { UiMock, type MockPaneSpec, type MockScene } from './UiMock';

const COLS = 80;
const ROWS = 24;

/** A folded row at tmux's line `y`: its header and one row, which the app leaves blank. */
const folded = (id: string, y: number, title: string): MockPaneSpec => ({
  id,
  x: 0,
  y,
  width: COLS,
  height: 1,
  title,
  active: false,
  rows: [],
  cursor: null,
});

const base = sceneFromFixture(asFixture(stack), 'bottom-open');

/** Three rows folded above the open one, which has the keyboard. */
export const STACKED: MockScene = {
  ...base,
  tree: null,
  panes: [
    folded('%0', 1, 'build'),
    folded('%1', 3, 'logs'),
    folded('%2', 5, 'tests'),
    {
      id: '%3',
      x: 0,
      y: 7,
      width: COLS,
      height: ROWS - 7,
      title: 'shell',
      active: true,
      rows: ['$ git status', 'On branch main', '$ '].map((text) => [{ text }]),
      cursor: { x: 2, y: 2, char: ' ' },
    },
  ],
};

export function StackLook() {
  const frame = useGridBox(COLS, ROWS);
  const fit = useFitZoom(frame ?? { width: 1, height: 1 });
  return (
    <div className="mp-row" data-stack-look>
      <figure ref={fit.ref} className="sb-unstyled mp-mock" style={{ margin: '8px 0 24px' }}>
        {frame && fit.zoom && (
          <div style={{ ...frame, zoom: fit.zoom }} role="img" aria-label="A stack of four rows">
            <UiMock scene={STACKED} frame={frame} cols={COLS} rows={ROWS} plain />
          </div>
        )}
      </figure>
      <div className="mp-text">
        <p>
          <strong>Pane stack.</strong> A tab of four rows, stacked: three are folded to their
          headers above the open one, each a card a step further back, narrower and fainter. The app
          today draws every folded row as wide as the open one, at full strength.
        </p>
      </div>
    </div>
  );
}
