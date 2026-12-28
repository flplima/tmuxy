/**
 * A question drawn over a pane, on a blurred scrim, from the pane's
 * `@tmuxy-ask` option (`domain/paneAsk.ts`). Two kinds:
 *
 * - `tmuxy pane send -t %3 'npm test' Enter`, run from another pane, does not
 *   send the keys: it asks "claude wants to send npm test. Allow?" and blocks
 *   until the answer chosen here is written back.
 * - `tmuxy pane ask "Deploy?" --choice yes --choice no` asks the person a
 *   question of a script's or an agent's own, with its choices as buttons or
 *   a line of text, and prints the answer.
 *
 * On portrait phones the active pane's question renders inside the phone bottom
 * sheet (`components/phone/PhoneAskSheet.tsx`) instead of cramped over the
 * shrunk 80-col terminal; landscape phones (which have no bottom sheet) and
 * unfocused panes fall back to this overlay.
 *
 * Besides a click, the keyboard answers while this pane holds it (↑/↓ or a
 * digit move the highlight, Enter takes it, Escape declines;
 * `machines/actors/keyboardActor`), and Cmd+Enter (Ctrl+Enter off macOS)
 * anywhere in the tab allows every send waiting in it.
 *
 * Nothing here holds DOM focus but a text question's field: the pane keeps
 * it, so keys typed while reading the question cannot leak into the shell
 * behind the overlay. The question's words are a script's free text, shown
 * as text, never as markup.
 */

import { memo, type ReactNode } from 'react';
import { useAppSelector, usePane } from '../machines/appHooks';
import {
  askAnswerCount,
  askArmed,
  askDialogLabel,
  askSelectedAttr,
  askSelection,
  paneOverlayAskFor,
} from '../domain/paneAsk';
import { selectPhoneBottomAskPaneId } from '../machines/selectors/keyboard';
import { AskBody } from './AskParts';
import './AskOverlay.css';
import type { PaneId } from '../domain/ids';

interface AskOverlayProps {
  paneId: PaneId;
}

export const AskOverlay = memo(function AskOverlay({ paneId }: AskOverlayProps) {
  const pane = usePane(paneId);
  const ask = paneOverlayAskFor(pane);
  const phoneSheetPaneId = useAppSelector(selectPhoneBottomAskPaneId);
  const count = ask ? askAnswerCount(ask) : 0;
  const selected = useAppSelector((context) => askSelection(context.askSelections, paneId, count));
  const armed = useAppSelector((context) => askArmed(context.askShown, paneId));

  if (!pane || !ask || phoneSheetPaneId === paneId) return null;

  return (
    <AskShell
      paneId={paneId}
      label={askDialogLabel(ask)}
      selected={askSelectedAttr(ask, selected)}
      armed={armed}
    >
      <AskBody paneId={paneId} ask={ask} selected={selected} />
    </AskShell>
  );
});

interface ShellProps {
  paneId: PaneId;
  label: string;
  /** The highlighted answer, as `data-ask-selected` says it. */
  selected: string;
  /** Whether Enter answers yet (`SEND_ASK_ARM_MS`), as `data-ask-armed` says it. */
  armed: boolean;
  children: ReactNode;
}

function AskShell({ paneId, label, selected, armed, children }: ShellProps) {
  return (
    <div
      className="ask-overlay"
      role="alertdialog"
      aria-label={label}
      data-pane-ask={paneId}
      data-ask-selected={selected}
      data-ask-armed={armed}
      // The pane keeps the keyboard: a click on the text must not take focus
      // from it, or the arrows and Enter would stop reaching the answers.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="ask-overlay-scrim" />
      <div className="ask-overlay-text" data-own-touch>
        {children}
      </div>
    </div>
  );
}
