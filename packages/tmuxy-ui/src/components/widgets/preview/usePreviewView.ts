/**
 * What the app holds for a preview pane's page (`previewViews`), for the file
 * the pane shows: the entry `HtmlPreview` starts from, and the two handlers
 * that put a kept value and a scroll position there.
 */

import { useCallback } from 'react';
import { useAppSelector, useAppSend } from '../../../machines/appHooks';
import type { PaneId } from '../../../domain/ids';
import type { PreviewDocument } from '../../../domain/preview';

export function usePreviewView(paneId: PaneId, doc: PreviewDocument | null) {
  const file = doc?.name ?? '';
  const send = useAppSend();
  const held = useAppSelector((ctx) => ctx.previewViews[paneId]);
  const onKeep = useCallback(
    (view: string) => send({ type: 'KEEP_PREVIEW_VIEW', paneId, file, view }),
    [send, paneId, file],
  );
  const onScroll = useCallback(
    (scroll: { x: number; y: number }) => send({ type: 'KEEP_PREVIEW_VIEW', paneId, file, scroll }),
    [send, paneId, file],
  );
  return { initial: held?.file === file ? held : null, onKeep, onScroll };
}
