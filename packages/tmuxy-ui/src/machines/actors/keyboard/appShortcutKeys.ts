/**
 * The keyboard actor's half of the app shortcuts (`domain/appShortcuts.ts`):
 * a keydown that is one runs its registry action, the way the menu item for
 * that action would.
 */

import type { AnyActorRef } from 'xstate';
import { appShortcutFor } from '../../../domain/appShortcuts';
import { actionRun } from '../../actionRuns';
import { closeGuiWindow, newGuiWindow } from '../../../infra/guiWindows';
import { isMacPlatform, isTauri } from '../../../infra/platform';
import { formatTmuxKey } from './keyFormatting';

/**
 * Runs the shortcut the keydown is, and says whether it was one. A key the
 * root table binds is the binding's, and an OS-window shortcut off the
 * desktop app (or from a script rather than the keyboard) is left as it came.
 */
export function runAppShortcut(
  event: KeyboardEvent,
  parent: AnyActorRef,
  rootBound: (key: string) => boolean,
  mac: boolean = isMacPlatform(),
): boolean {
  const action = appShortcutFor(event, mac);
  if (!action || rootBound(formatTmuxKey(event))) return false;
  const run = actionRun(action);
  switch (run.kind) {
    case 'op':
      parent.send({ type: 'DISPATCH_OP', op: run.op });
      break;
    case 'event':
      parent.send(run.event);
      break;
    case 'local': {
      if (!isTauri() || event.isTrusted === false) return false;
      if (run.local.verb === 'window-new') newGuiWindow();
      else if (run.local.verb === 'window-close') closeGuiWindow();
      else return false;
      break;
    }
    default:
      return false;
  }
  event.preventDefault();
  return true;
}
