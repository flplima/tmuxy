/**
 * previewViews state — what a preview page keeps across a reload or while it
 * is not drawn (`tmuxy.keep`, its scroll), and the methods its plugin
 * declares for it. Local to the client.
 */

export const previewViewsState = {
  on: {
    KEEP_PREVIEW_VIEW: { actions: 'previewViews_keep' },
    CALL_PREVIEW_METHOD: { actions: 'previewViews_call' },
    SET_PREVIEW_METHODS: { actions: 'previewViews_methods' },
  },
} as const;
