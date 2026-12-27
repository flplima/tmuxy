/**
 * previewViews state — what a preview page keeps across a reload or while it
 * is not drawn (`tmuxy.keep`, its scroll). Local to the client.
 */

export const previewViewsState = {
  on: {
    KEEP_PREVIEW_VIEW: { actions: 'previewViews_keep' },
  },
} as const;
