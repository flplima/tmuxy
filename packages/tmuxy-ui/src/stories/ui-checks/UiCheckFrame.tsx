/**
 * The app and the mock of the same recorded state, stacked, each in a frame
 * of the same size, so a person compares them by eye and a play function by
 * what they draw (`drawnCompare.ts`).
 */

import { FixtureApp, type FixtureAppProps } from '../FixtureHarness';
import { useGridBox } from '../gridBox';
import { UiMock, type MockScene } from './UiMock';

const label = { margin: '8px 12px', font: '600 13px sans-serif', color: '#ccc' } as const;

/** Out of sight, the state a motion starts from: the mock's from-boxes are measured on it. */
const hidden = { position: 'absolute', inset: 0, visibility: 'hidden' } as const;

export function UiCheckFrame({
  scene,
  before,
  ...app
}: FixtureAppProps & { scene: MockScene; before?: MockScene }) {
  const frame = useGridBox(app.fixture.cols, app.fixture.rows);
  const grid = { cols: app.fixture.cols, rows: app.fixture.rows };
  return (
    <div style={{ background: '#222', paddingBottom: 12 }}>
      <h2 style={label}>App</h2>
      <div data-ui-app style={{ width: 'fit-content' }}>
        <FixtureApp {...app} />
      </div>
      <h2 style={label}>Mock</h2>
      <div data-ui-mock-frame style={{ position: 'relative', width: 'fit-content' }}>
        {frame && <UiMock scene={scene} frame={frame} {...grid} />}
        {frame && before && (
          <div data-ui-mock-before style={hidden} aria-hidden="true">
            <UiMock scene={before} frame={frame} {...grid} />
          </div>
        )}
      </div>
    </div>
  );
}
