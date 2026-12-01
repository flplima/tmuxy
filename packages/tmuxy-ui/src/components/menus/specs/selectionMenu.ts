/**
 * The selection menu (`menu.selection`): copy the selected text, type it
 * into the pane, or hand it to a plugin's selection action (which gets it in
 * a file). From the layout (`layoutMenu.ts`); with no app state given, the
 * shipped defaults.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import type { PluginInfo } from '../../../domain/plugins';
import { areaMenu } from './layoutMenu';
import { menuScope } from './menuScope';
import { hostEnv } from './paneMenu';
import type { AppMenuSpec } from './actions';

export function selectionMenuSpec(
  plugins: ReadonlyArray<PluginInfo> = [],
  ctx: AppMachineContext | null = null,
): AppMenuSpec {
  return areaMenu(menuScope(ctx, hostEnv(), 'menu.selection', { plugins }));
}
