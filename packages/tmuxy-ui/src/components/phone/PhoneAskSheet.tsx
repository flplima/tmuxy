/**
 * PhoneAskSheet: renders the active pane's pending `@tmuxy-ask` question
 * (send approval or `tmuxy pane ask`) inside the portrait phone bottom sheet
 * with full-width, thumb-sized buttons and readable mobile typography, leaving
 * the terminal above unobstructed.
 */

import { memo } from 'react';
import { useAppSelector, usePane } from '../../machines/appHooks';
import {
  askAnswerCount,
  askArmed,
  askDialogLabel,
  askSelectedAttr,
  askSelection,
  paneOverlayAskFor,
} from '../../domain/paneAsk';
import { AskBody } from '../AskParts';
import type { PaneId } from '../../domain/ids';
import './PhoneAskSheet.css';

export const PhoneAskSheet = memo(function PhoneAskSheet({ paneId }: { paneId: PaneId }) {
  const pane = usePane(paneId);
  const ask = paneOverlayAskFor(pane);
  const count = ask ? askAnswerCount(ask) : 0;
  const selected = useAppSelector((context) => askSelection(context.askSelections, paneId, count));
  const armed = useAppSelector((context) => askArmed(context.askShown, paneId));

  if (!pane || !ask) return null;

  return (
    <div
      className={`phone-ask phone-ask-${ask.kind}`}
      role="alertdialog"
      aria-label={askDialogLabel(ask)}
      data-pane-ask={paneId}
      data-ask-selected={askSelectedAttr(ask, selected)}
      data-ask-armed={armed}
      data-own-touch
      onMouseDown={(e) => e.preventDefault()}
    >
      <AskBody paneId={paneId} ask={ask} selected={selected} touch />
    </div>
  );
});
