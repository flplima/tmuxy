/**
 * The `preview` widget: a local markdown document or page (`tmuxy open`,
 * `tmuxy-widget-preview`), read again whenever the rev in the pane's widget lines
 * changes. The document keeps showing while the next one is read, and on a
 * failed read.
 */

import { useCallback, useRef, useState } from 'react';
import { HtmlPreview } from './HtmlPreview';
import { MarkdownPreview } from './MarkdownPreview';
import { usePreviewSource, type PreviewSource } from './previewSource';
import { usePaneTheme, usePreviewTheme } from './previewTheme';
import { useKeyedRequest } from './useKeyedRequest';
import { usePreviewMethods } from './usePreviewMethods';
import { usePreviewView } from './usePreviewView';
import { useSwallowedTyping } from '../useSwallowedTyping';
import { WidgetMessage } from '../WidgetFrame';
import type { WidgetProps } from '../registry';
import { logFailure } from '../../../infra/logFailure';
import { parsePreviewLines } from '../../../domain/preview';
import { TmuxOp } from '../../../domain/commands';
import type { PaneId } from '../../../domain/ids';
import './preview.css';
import { useAppSelector, useAppSend } from '../../../machines/appHooks';
import { selectPaneHoldsKeyboard } from '../../../machines/selectors/keyboard';

/** What a page or a markdown form may have the app do. */
function usePageActions(paneId: PaneId, source: PreviewSource) {
  const send = useAppSend();
  // What a form control or the page says, typed into this pane as one line
  // for `tmuxy-widget-preview`, and only while tmux finds it previewing.
  const onLine = useCallback(
    (json: string) => send({ type: 'DISPATCH_OP', op: TmuxOp.SendPreviewLine({ paneId, json }) }),
    [send, paneId],
  );
  const onEmit = useCallback((json: string) => onLine(`{"emit":${json}}`), [onLine]);
  // A method the page asks for runs on the host; the page gets no answer, and
  // sees what the method changes through its data file.
  const onCall = useCallback(
    (method: string, json: string) =>
      source.callMethod(method, json).catch((e: unknown) => logFailure('preview call', e)),
    [source],
  );
  // A press in a page never reaches the pane around it: its bridge says so.
  const onPress = useCallback(() => send({ type: 'SELECT_PANE', paneId }), [send, paneId]);
  return { onLine, onEmit, onCall, onPress };
}

/** The marker's lines; a pane with room for the marker alone keeps the page it had. */
function usePreviewLines(lines: WidgetProps['lines']) {
  const read = parsePreviewLines(lines);
  const lastRead = useRef(read);
  if (read.rev) lastRead.current = read;
  return lastRead.current;
}

export function PreviewWidget({ paneId, lines }: WidgetProps) {
  const { rev, themed, data: dataRev } = usePreviewLines(lines);

  const source = usePreviewSource(paneId);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const theme = usePaneTheme(usePreviewTheme(), box);
  const active = useAppSelector((ctx) => selectPaneHoldsKeyboard(ctx, paneId));
  const doc = useKeyedRequest(rev || null, source.readDocument);
  // The page's data file, read again whenever its fingerprint changes. A read
  // that fails keeps the last value and draws nothing over the page.
  const hasData = dataRev !== '' && dataRev !== 'missing';
  const data = useKeyedRequest(hasData ? dataRev : null, () =>
    source.readData().catch((e: unknown) => {
      logFailure('preview data', e);
      throw e;
    }),
  );
  const pageUp = useRef(false);
  const firstDataPending = hasData && data.value === null && data.error === null && !pageUp.current;
  useSwallowedTyping(active);
  const { onLine, onEmit, onCall, onPress } = usePageActions(paneId, source);
  // What the page keeps and where it was scrolled to, held by the app for this
  // pane and file: a page drawn again, or brought back, opens as it was.
  const view = usePreviewView(paneId, doc.value);
  // The page's methods, for the pane's menu and the palette.
  usePreviewMethods(paneId, source, doc.value);

  if (!doc.value) {
    return <WidgetMessage>{doc.error ?? 'Loading...'}</WidgetMessage>;
  }
  // The first page waits for the first data, so `tmuxy.data` is set before its
  // scripts run. Once any page is up, nothing waits again: the file's later
  // changes reach the page as messages.
  if (doc.value.kind === 'html' && firstDataPending) {
    return <WidgetMessage>Loading...</WidgetMessage>;
  }
  if (doc.value.kind === 'html') pageUp.current = true;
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
          active={active}
          key={doc.value.name}
          doc={doc.value}
          theme={themed ? theme : null}
          source={source}
          data={data.value}
          initial={view.initial}
          onEmit={onEmit}
          onKeep={view.onKeep}
          onCall={onCall}
          onScroll={view.onScroll}
          onPress={onPress}
        />
      )}
    </div>
  );
}
