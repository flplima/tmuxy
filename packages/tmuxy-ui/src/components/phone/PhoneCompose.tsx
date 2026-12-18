/**
 * The compose sheet ⌨ held opens (useComposeHold.ts), for the active pane.
 * Drawn by the App, beside the phone's body rather than in the key row, so
 * turning the phone, which moves the row, keeps the sheet and its keyboard up.
 */

import { useAppSelector, useAppSend } from '../../machines/appHooks';
import { selectPaneById } from '../../machines/selectors/panesAndSidebars';
import { TmuxOp } from '../../domain/commands';
import { ComposeSheet } from './ComposeSheet';
import type { ComposeHold } from './useComposeHold';

export function PhoneCompose({ compose }: { compose: ComposeHold }) {
  const send = useAppSend();
  const activePaneId = useAppSelector((ctx) => ctx.activePaneId);
  const activePane = useAppSelector((ctx) =>
    activePaneId ? selectPaneById(ctx, activePaneId) : undefined,
  );
  if (!compose.composing) return null;
  return (
    <ComposeSheet
      title={
        activePane
          ? `Send to pane ${activePane.tmuxId} - ${activePane.command}`
          : 'Send to the pane'
      }
      inputRef={compose.inputRef}
      onSend={(text) => {
        if (!activePaneId) return;
        send({ type: 'DISPATCH_OP', op: TmuxOp.PasteText({ target: activePaneId, text }) });
      }}
      onClose={compose.close}
    />
  );
}
