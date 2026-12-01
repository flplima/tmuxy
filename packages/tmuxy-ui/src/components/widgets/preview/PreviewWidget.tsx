/**
 * The `preview` widget: a local markdown document or page (`tmuxy open`,
 * `tmuxy-widget-preview`), read again whenever the rev in the pane's widget lines
 * changes. The document keeps showing while the next one is read, and on a
 * failed read.
 */

import { useCallback, useState } from 'react';
import { HtmlPreview } from './HtmlPreview';
import { MarkdownPreview } from './MarkdownPreview';
import { usePreviewSource } from './previewSource';
import { usePaneTheme, usePreviewTheme } from './previewTheme';
import { useKeyedRequest } from './useKeyedRequest';
import { useSwallowedTyping } from '../useSwallowedTyping';
import { WidgetMessage } from '../WidgetFrame';
import type { WidgetProps } from '../registry';
import { parsePreviewLines } from '../../../domain/preview';
import { TmuxOp } from '../../../domain/commands';
import './preview.css';
import { useAppSelector, useAppSend } from '../../../machines/appHooks';
import { selectPaneHoldsKeyboard } from '../../../machines/selectors/keyboard';

export function PreviewWidget({ paneId, lines }: WidgetProps) {
  const { rev, themed } = parsePreviewLines(lines);

  const send = useAppSend();
  const source = usePreviewSource(paneId);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const theme = usePaneTheme(usePreviewTheme(), box);
  const active = useAppSelector((ctx) => selectPaneHoldsKeyboard(ctx, paneId));
  const doc = useKeyedRequest(rev || null, source.readDocument);
  useSwallowedTyping(active);
  // What a form control or the page says, typed into this pane as one line
  // for `tmuxy-widget-preview`, and only while tmux finds it previewing.
  const onLine = useCallback(
    (json: string) => send({ type: 'DISPATCH_OP', op: TmuxOp.SendPreviewLine({ paneId, json }) }),
    [send, paneId],
  );
  const onEmit = useCallback((json: string) => onLine(`{"emit":${json}}`), [onLine]);

  if (!doc.value) {
    return <WidgetMessage>{doc.error ?? 'Loading...'}</WidgetMessage>;
  }
  return (
    <div ref={setBox} className="preview" data-preview-kind={doc.value.kind}>
      {doc.error && <div className="preview-error-banner">{doc.error}</div>}
      {doc.value.kind === 'markdown' ? (
        <MarkdownPreview
          doc={doc.value}
          theme={theme}
          source={source}
          active={active}
          onLine={onLine}
        />
      ) : (
        <HtmlPreview
          doc={doc.value}
          theme={themed ? theme : null}
          source={source}
          onEmit={onEmit}
        />
      )}
    </div>
  );
}
