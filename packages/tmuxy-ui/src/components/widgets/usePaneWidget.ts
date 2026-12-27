import { useAppActor, useAppSelector, usePane } from '../../machines/appHooks';
import { paneWidgetOf } from './registry';
import type { AppMenuSpec } from '../menus/specs/actions';
import type { PaneId } from '../../domain/ids';

const NO_ITEMS: AppMenuSpec = [];

/** Read from a snapshot, not subscribed to: a menu lives only while it is open. */
export function useWidgetMenuItems(paneId: PaneId | null | undefined): AppMenuSpec {
  const actor = useAppActor();
  const widget = paneWidgetOf(usePane(paneId ?? null));
  // A widget's menu may list what the app learns of its page after it is drawn.
  useAppSelector((ctx) => ctx.previewMethods);
  if (!paneId || !widget?.definition.selectMenuItems) return NO_ITEMS;
  return widget.definition.selectMenuItems(actor.getSnapshot().context, paneId, widget.lines);
}
