/**
 * The methods the page a preview pane shows declares (`pane_methods`), read
 * once per document and handed to the app, which holds them by pane for the
 * pane's menu and the palette. A document that is not a page, or whose page
 * declares none, clears them; a read that fails keeps what was held.
 */

import { useEffect } from 'react';
import { useAppSend } from '../../../machines/appHooks';
import { logFailure } from '../../../infra/logFailure';
import type { PaneId } from '../../../domain/ids';
import type { PreviewDocument } from '../../../domain/preview';
import type { PreviewSource } from './previewSource';

export function usePreviewMethods(
  paneId: PaneId,
  source: PreviewSource,
  doc: PreviewDocument | null,
) {
  const send = useAppSend();
  const page = doc?.kind === 'html' ? doc : null;
  const notAPage = doc !== null && doc.kind !== 'html';
  useEffect(() => {
    if (notAPage) send({ type: 'SET_PREVIEW_METHODS', paneId, methods: [] });
  }, [notAPage, send, paneId]);
  useEffect(() => {
    if (!page) return;
    let live = true;
    source
      .readMethods()
      .then((methods) => live && send({ type: 'SET_PREVIEW_METHODS', paneId, methods }))
      .catch((e: unknown) => logFailure('preview methods', e));
    return () => {
      live = false;
    };
  }, [source, send, paneId, page]);
}
