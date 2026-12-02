/**
 * What choosing an app menu item does: the `ActionRun` of the registry action
 * the item names (`domain/actions/registry.ts`). `actionItem` and
 * `actionCheckbox` build an item from its action, so its id, label, icon,
 * key hint and run all come from one entry. The constructors below are for
 * what is not an action: a submenu's `onOpen`, a plugin's own action.
 */

import type { AppMachineEvent } from '../../../machines/types/events';
import type { TmuxOp } from '../../../domain/commands';
import type { KeyBindings } from '../../../domain/wire';
import type { MenuNode, MenuSpec } from '../../../domain/menus/spec';
import type { MenuIconName } from '../../../domain/menus/icons';
import { actionKeyHint } from '../../../domain/actions/keys';
import {
  actionDef,
  type ActionArgs,
  type ActionTarget,
  type CoreActionId,
  type MenuLocal,
} from '../../../domain/actions/registry';
import { actionRun, type ActionRun } from '../../../machines/actionRuns';

export type AppMenuAction = ActionRun;
export type AppMenuNode = MenuNode<AppMenuAction>;
export type AppMenuSpec = MenuSpec<AppMenuAction>;

export const op = (op: TmuxOp): AppMenuAction => ({ kind: 'op', op });
export const event = (event: AppMachineEvent): AppMenuAction => ({ kind: 'event', event });
export const local = (local: MenuLocal): AppMenuAction => ({ kind: 'local', local });

export interface ActionItemOptions {
  target?: ActionTarget;
  args?: ActionArgs;
  /** The item id, for a family whose id is built from its args (`theme-set-dracula`). */
  id?: string;
  label?: string;
  icon?: MenuIconName;
  disabled?: boolean;
  /** Set (even to undefined) to replace the hint the action's key gives. */
  keyHint?: string;
  accelerator?: string;
  /** The palette's ⌘K beside ctrl+shift+k: the platform the hint is for. */
  isMac?: boolean;
  data?: Record<string, string>;
  className?: string;
  testId?: string;
}

type ItemNode = Extract<AppMenuNode, { kind: 'item' }>;
type CheckboxNode = Extract<AppMenuNode, { kind: 'checkbox' }>;

function base(
  keybindings: KeyBindings | null,
  actionId: CoreActionId,
  options: ActionItemOptions,
): Omit<ItemNode, 'kind' | 'icon'> {
  const def = actionDef(actionId);
  const { target, args, isMac, id, label, keyHint: _hint, icon: _icon, ...rest } = options;
  const keyHint =
    'keyHint' in options ? options.keyHint : actionKeyHint(keybindings, actionId, args, isMac);
  return {
    id: id ?? def.menu ?? actionId,
    actionId,
    label: label ?? def.title,
    keyHint,
    ...(def.accelerator ? { accelerator: def.accelerator } : {}),
    ...(def.destructive ? { destructive: true } : {}),
    ...rest,
    action: actionRun(actionId, target, args),
  };
}

/** A menu item that runs `actionId`. */
export function actionItem(
  keybindings: KeyBindings | null,
  actionId: CoreActionId,
  options: ActionItemOptions = {},
): ItemNode {
  const icon = options.icon ?? actionDef(actionId).icon;
  return { kind: 'item', ...base(keybindings, actionId, options), ...(icon ? { icon } : {}) };
}

/** A checkbox item that runs `actionId`. */
export function actionCheckbox(
  keybindings: KeyBindings | null,
  actionId: CoreActionId,
  checked: boolean,
  options: ActionItemOptions = {},
): CheckboxNode {
  const node = base(keybindings, actionId, options);
  return { kind: 'checkbox', ...node, checked };
}
