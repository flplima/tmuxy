/**
 * The caller measures the frame's pixel size and passes it in: each pane's
 * scale comes from it. Until it is known the boxes show their labels. A
 * widget pane has no screen to scale (the app draws it), so its box shows the
 * widget's icon and title, at the card's own size so it reads.
 */

import { Terminal } from './terminal/Terminal';
import { PaneTab } from './PaneTab';
import { PaneIcon } from './PaneIcon';
import { paneWidgetOf } from './widgets/registry';
import { useAppSelector } from '../machines/appHooks';
import type { SlotBox } from '../domain/tabOverview';
import type { TmuxPane } from '../domain/client';

interface TabShotProps {
  boxes: readonly SlotBox[];
  frameSize: { width: number; height: number } | null;
  charWidth: number;
  charHeight: number;
  /** Caption each pane with its own header. */
  headers?: boolean;
}

/** A widget pane's picture: its icon and title on the pane's background. */
function WidgetMark({ pane, title }: { pane: TmuxPane; title: string | undefined }) {
  return (
    <div className="tab-shot-widget" data-testid="tab-shot-widget">
      <PaneIcon pane={pane} titleOverride={title} className="tab-shot-widget-icon" />
      <span className="tab-shot-widget-title">{title || pane.title || pane.command}</span>
    </div>
  );
}

type TabShotBoxProps = Omit<TabShotProps, 'boxes'> & { box: SlotBox };

function TabShotBox({ box, frameSize, charWidth, charHeight, headers }: TabShotBoxProps) {
  const { pane } = box;
  const widget = paneWidgetOf(pane);
  // The title the widget gives its pane, as the live header shows it.
  const title = useAppSelector((context) =>
    widget?.definition.selectTitle?.(context, pane.tmuxId, widget.lines),
  );
  // Each axis scales on its own, so the screen fills the box the way the
  // pane fills its share of the tab.
  const naturalW = box.cols * charWidth;
  const naturalH = box.rows * charHeight;
  const shot =
    frameSize && naturalW > 0 && naturalH > 0
      ? {
          width: naturalW,
          height: naturalH,
          transform: `scale(${(frameSize.width * box.width) / 100 / naturalW}, ${
            (frameSize.height * box.height) / 100 / naturalH
          })`,
        }
      : null;
  return (
    <div
      className={`tab-overview-box${box.active ? ' is-active' : ''}`}
      data-pane-id={box.paneId}
      style={{
        left: `${box.left}%`,
        top: `${box.top}%`,
        width: `${box.width}%`,
        height: `${box.height}%`,
      }}
    >
      {headers && shot && (
        <div className="tab-shot-header" style={{ width: shot.width, transform: shot.transform }}>
          <div className={`pane-header${box.active ? ' pane-header-active' : ''}`}>
            <PaneTab pane={pane} isActivePane={box.active} titleOverride={title} still />
          </div>
        </div>
      )}
      {widget ? (
        <WidgetMark pane={pane} title={title} />
      ) : shot ? (
        <div className="tab-overview-shot" style={shot}>
          <Terminal
            content={pane.content}
            width={box.cols}
            height={box.rows}
            isActive={false}
            paneId={box.paneId}
            links={false}
          />
        </div>
      ) : (
        <span className="tab-overview-box-label">{box.label}</span>
      )}
    </div>
  );
}

export function TabShot({ boxes, frameSize, charWidth, charHeight, headers }: TabShotProps) {
  return (
    <>
      {boxes.map((box) => (
        <TabShotBox
          key={box.paneId}
          box={box}
          frameSize={frameSize}
          charWidth={charWidth}
          charHeight={charHeight}
          headers={headers}
        />
      ))}
    </>
  );
}
