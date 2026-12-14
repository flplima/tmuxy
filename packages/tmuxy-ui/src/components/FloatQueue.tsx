/**
 * The tab's minimized floats, as pills at the right end of the status line
 * (`slot`), where they cover no pane's edge or text, the first minimized
 * against the end and the rest growing leftwards (`@tmuxy-float-minimized`).
 * While the line is not drawn they sit at the right end of the panes' bottom
 * edge instead. Their panes keep running: a dev server or a
 * log tail stays one click away without covering the panes. A pill leads
 * with the pane's face, as its header does: the state while the pane has one
 * (working, waiting, failed, new output), else its program's icon. A click
 * brings the float back, and its ✕ closes it. A pill whose float is still
 * shrinking into it waits, hidden, and lights its ring once the float lands;
 * as it goes, it leaves its box for the float to grow back out of.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppSend, useAppSelector, usePane } from '../machines/appHooks';
import { selectMinimizedFloats } from '../machines/selectors/panesAndSidebars';
import { getTabText } from './paneTabDisplay';
import { PaneFace } from './PaneTab';
import type { PaneId } from '../domain/ids';
import type { PillBoxes } from './floatMotion';
import './FloatQueue.css';

interface PillProps {
  paneId: PaneId;
  /** Its float is still on its way in. */
  arriving: boolean;
  pillBoxes: PillBoxes;
}

function FloatPill({ paneId, arriving, pillBoxes }: PillProps) {
  const pane = usePane(paneId);
  const send = useAppSend();
  const ref = useRef<HTMLSpanElement>(null);
  // Landed: it was waiting for its float, and the float is in.
  const [landed, setLanded] = useState(false);
  const [wasArriving, setWasArriving] = useState(arriving);
  if (wasArriving !== arriving) {
    setWasArriving(arriving);
    if (!arriving) setLanded(true);
  }

  const drawn = pane !== undefined;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    return () => {
      pillBoxes.set(paneId, el.getBoundingClientRect());
    };
  }, [paneId, pillBoxes, drawn]);

  if (!pane) return null;
  const title = getTabText(pane);
  const state = arriving ? ' is-arriving' : landed ? ' is-landed' : '';
  return (
    <span ref={ref} className={`float-queue-pill${state}`} data-float-pill={paneId}>
      <button
        type="button"
        className="float-queue-restore"
        aria-label={`Show ${title}`}
        onClick={() => send({ type: 'MINIMIZE_FLOAT', paneId, minimized: false })}
      >
        <PaneFace pane={pane} />
        <span className="float-queue-title">{title}</span>
      </button>
      <button
        type="button"
        className="float-queue-close"
        aria-label={`Close ${title}`}
        onClick={() => send({ type: 'CLOSE_FLOAT', paneId })}
      >
        ✕
      </button>
      {landed && <span className="float-queue-cue" aria-hidden="true" />}
    </span>
  );
}

export function FloatQueue({
  arriving,
  pillBoxes,
  slot,
}: {
  arriving: ReadonlySet<PaneId>;
  pillBoxes: PillBoxes;
  /** The status line's slot, or null while the line is not drawn. */
  slot: HTMLElement | null;
}) {
  const minimized = useAppSelector(selectMinimizedFloats);
  if (minimized.length === 0) return null;
  const queue = (
    <div
      className={`float-queue${slot ? ' is-in-status' : ''}`}
      role="toolbar"
      aria-label="Minimized floats"
    >
      {/* Newest first, so the DOM reads left to right as the pills sit. */}
      {[...minimized].reverse().map((float) => (
        <FloatPill
          key={float.paneId}
          paneId={float.paneId}
          arriving={arriving.has(float.paneId)}
          pillBoxes={pillBoxes}
        />
      ))}
    </div>
  );
  return slot ? createPortal(queue, slot) : queue;
}
