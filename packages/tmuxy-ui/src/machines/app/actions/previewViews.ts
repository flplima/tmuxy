/**
 * What a preview page keeps for its pane: the value it handed to `tmuxy.keep`
 * and where it was scrolled to, so a page drawn again (the file changed, the
 * theme changed) or brought back (a tab, a group member, a zoom) opens as it
 * was. Held per client, by pane id, and never sent to the server.
 *
 * An entry names the file it was kept for: a pane that shows another file
 * replaces it. It goes when its pane closes or stops being a preview
 * (`prunePreviewViews`, run on every model update).
 */

import { assignCtx, type Ctx } from '../actionTypes';
import type { PaneId } from '../../../domain/ids';
import type { TmuxPane } from '../../../domain/client';
import type { PreviewView } from '../../../domain/preview';

/**
 * Whether `pane` is, or may be, a preview. A hidden member of a pane group
 * lists no widget tag while it is out of sight, so a group member with no tag
 * keeps what it has; any other pane must be tagged `preview`.
 */
function mayHoldPreview(pane: Pick<TmuxPane, 'paneWidget' | 'groupId'>): boolean {
  return pane.paneWidget === 'preview' || (!pane.paneWidget && pane.groupId != null);
}

/** Keep an entry only while a pane with that id is a preview; a hidden tab's pane counts. */
export function prunePreviewViews(context: Ctx): Record<PaneId, PreviewView> {
  const kept: Record<PaneId, PreviewView> = {};
  for (const pane of context.panes) {
    const entry = context.previewViews[pane.tmuxId];
    if (entry && mayHoldPreview(pane)) kept[pane.tmuxId] = entry;
  }
  return kept;
}

export const previewViewsActions = {
  previewViews_keep: assignCtx(({ context, event }) => {
    if (event.type !== 'KEEP_PREVIEW_VIEW') return {};
    const pane = context.panes.find((p) => p.tmuxId === event.paneId);
    if (!pane || !mayHoldPreview(pane)) return {};
    const old = context.previewViews[event.paneId];
    const before =
      old?.file === event.file ? old : { file: event.file, scroll: { x: 0, y: 0 }, view: null };
    return {
      previewViews: {
        ...context.previewViews,
        [event.paneId]: {
          file: event.file,
          scroll: event.scroll ?? before.scroll,
          view: event.view ?? before.view,
        },
      },
    };
  }),
};
