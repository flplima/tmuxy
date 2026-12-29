/**
 * What a preview page keeps for its pane: the value it handed to `tmuxy.keep`
 * and where it was scrolled to, so a page drawn again (the file changed, the
 * theme changed) or brought back (a tab, a group member, a zoom) opens as it
 * was. Held per client, by pane id, and never sent to the server.
 *
 * An entry names the file it was kept for: a pane that shows another file
 * replaces it. It goes when its pane closes or stops being a preview
 * (`prunePreviews`, run on every model update). The methods the pane's
 * page declares are held the same way (`previewMethods`).
 */

import { sendTo } from 'xstate';
import { act, assignCtx, type Ctx } from '../actionTypes';
import { invokeEvent } from '../../actors/tmuxActor';
import type { PaneId } from '../../../domain/ids';
import type { TmuxPane } from '../../../domain/client';

/**
 * Whether `pane` is, or may be, a preview. A hidden member of a pane group
 * lists no widget tag while it is out of sight, so a group member with no tag
 * keeps what it has; any other pane must be tagged `preview`.
 */
function mayHoldPreview(pane: Pick<TmuxPane, 'paneWidget' | 'groupId'>): boolean {
  return pane.paneWidget === 'preview' || (!pane.paneWidget && pane.groupId != null);
}

/**
 * How long a preview missing from the pane list counts as still there: a pane
 * being swapped into a group is listed nowhere for a moment.
 */
const GONE_GRACE_MS = 2000;

/** The previews missing from `panes`, by when they went; forgotten after `GONE_GRACE_MS`. */
function previewsGone(context: Ctx, panes: readonly TmuxPane[]): Record<PaneId, number> {
  const now = Date.now();
  const listed = new Set(panes.map((pane) => pane.tmuxId));
  const gone: Record<PaneId, number> = {};
  for (const [id, at] of Object.entries(context.previewsGone) as [PaneId, number][]) {
    if (!listed.has(id) && now - at <= GONE_GRACE_MS) gone[id] = at;
  }
  for (const pane of context.panes) {
    if (mayHoldPreview(pane) && !listed.has(pane.tmuxId)) gone[pane.tmuxId] = now;
  }
  return gone;
}

/**
 * What the app holds for previews, once `panes` are listed: an entry stays
 * while a pane with that id is a preview (a hidden tab's pane counts), or went
 * only just now.
 */
export function prunePreviews(
  context: Ctx,
  panes: readonly TmuxPane[],
): Pick<Ctx, 'previewsGone' | 'previewViews' | 'previewMethods'> {
  const gone = previewsGone(context, panes);
  const holders = new Set<string>(Object.keys(gone));
  for (const pane of panes) if (mayHoldPreview(pane)) holders.add(pane.tmuxId);
  const held = <T>(entries: Record<PaneId, T>) =>
    Object.fromEntries(Object.entries(entries).filter(([id]) => holders.has(id))) as Record<
      PaneId,
      T
    >;
  return {
    previewsGone: gone,
    previewViews: held(context.previewViews),
    previewMethods: held(context.previewMethods),
  };
}

export const previewViewsActions = {
  previewViews_keep: assignCtx(({ context, event }) => {
    if (event.type !== 'KEEP_PREVIEW_VIEW') return {};
    const pane = context.panes.find((p) => p.tmuxId === event.paneId);
    // A page hands its scroll over as it unmounts, which its pane's absence causes.
    if (pane ? !mayHoldPreview(pane) : !(event.paneId in context.previewsGone)) return {};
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

  previewViews_methods: assignCtx(({ context, event }) => {
    if (event.type !== 'SET_PREVIEW_METHODS') return {};
    if (event.methods.length === 0 && !context.previewMethods[event.paneId]) return {};
    const { [event.paneId]: _old, ...others } = context.previewMethods;
    return {
      previewMethods:
        event.methods.length > 0 ? { ...others, [event.paneId]: event.methods } : others,
    };
  }),

  /** Run a method with no arguments, as the page's own `tmuxy.call` does: through the host. */
  previewViews_call: act(({ event, enqueue }) => {
    if (event.type !== 'CALL_PREVIEW_METHOD') return;
    enqueue(
      sendTo(
        'tmux',
        invokeEvent({
          cmd: 'call_page_method',
          args: { paneId: event.paneId, method: event.method, args: '{}' },
        }),
      ),
    );
  }),
};
