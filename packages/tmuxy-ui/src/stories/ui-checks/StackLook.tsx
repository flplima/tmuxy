/**
 * The look of a stack, in the notes on pane motion: still mocks of a tab with
 * one, three and five rows folded behind the open one, all of them in the
 * same fixed fold area two rows tall (domain/stackFold.ts, `stackScenes.ts`,
 * `mockStack.css`), and how tmux sizes the window for it. The static check
 * `UI checks/Static` holds the app to the same mock.
 */

import { useGridBox } from '../gridBox';
import { useFitZoom } from './fitZoom';
import { stackScene, STACK_COLS, STACK_ROWS, type Row } from './stackScenes';
import { UiMock, type MockScene } from './UiMock';

const TITLES = ['lint', 'docs', 'build', 'logs', 'tests'];

/** `n` rows folded above the open shell, the nearest last. */
const folded = (n: number): MockScene => {
  const rows: Row[] = TITLES.slice(-n).map((title, i) => [{ id: `%${i}`, title }]);
  return stackScene([...rows, [{ id: '%9', title: 'shell' }]], n, '%9');
};

const STACK_LOOKS = [1, 3, 5].map((n) => ({ n, scene: folded(n) }));

function Look({ n, scene }: { n: number; scene: MockScene }) {
  const frame = useGridBox(STACK_COLS, STACK_ROWS);
  const fit = useFitZoom(frame ?? { width: 1, height: 1 });
  const label = `A stack with ${n} folded ${n === 1 ? 'row' : 'rows'}`;
  return (
    <figure ref={fit.ref} className="sb-unstyled mp-mock" style={{ margin: '8px 0' }}>
      {frame && fit.zoom && (
        <div style={{ ...frame, zoom: fit.zoom }} role="img" aria-label={label} data-fold={n}>
          <UiMock scene={scene} frame={frame} cols={STACK_COLS} rows={STACK_ROWS} plain />
        </div>
      )}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export function StackLook() {
  return (
    <div data-stack-look>
      <div className="mp-pair">
        {STACK_LOOKS.map((look) => (
          <Look key={look.n} {...look} />
        ))}
      </div>
      <p>
        <strong>Pane stack.</strong> The open row has the keyboard. Every other row is folded to a
        card behind it, and all the folded rows share one area two rows tall, however many there
        are. One folded row has both rows. With more, the nearest card has a row and a quarter and
        shows its glyph and title. The cards further back share the other three quarters of a row as
        thin edges, each a step narrower and fainter. Up to four edges show; any more are tucked
        behind the last. With rows folded above and below the open one, each side has one row: its
        nearest card’s header, the others tucked behind it. The open row always keeps the tab’s rows
        minus two.
      </p>
      <p>
        <strong>In tmux.</strong> tmux gives each folded row two lines: its header and one blank
        row. So the open row would lose two lines for every row folded. To keep the open row at the
        tab’s rows minus two, the app makes the tmux window taller than the rows it shows, by two
        lines for every folded row past the first, and draws all the folded rows inside the two
        rows. For example, 40 rows on screen and 5 rows folded: the tmux window is 48 rows (40 + 2 ×
        4), the folded rows take 10 lines there, and the open row keeps 37 lines of text under its
        header, which is what the screen shows under the two rows of cards. With one row folded
        nothing changes: its two lines are the fold area. Zoomed, the window is the screen’s size
        again, and so it is once the tab is unstacked.
      </p>
    </div>
  );
}
