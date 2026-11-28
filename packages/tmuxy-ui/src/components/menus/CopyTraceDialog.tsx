/**
 * Debug > Copy Trace…: the last actions of the trace, redacted for sharing,
 * shown in full before anything is copied. Session names, paths, error text,
 * command arguments and marker labels are already placeholders
 * (`trace::share` in tmuxy-core); what the preview shows is exactly what
 * the Copy button puts on the clipboard. Nothing is sent anywhere.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Effect, Exit } from 'effect';
import { writeClipboard } from '../../infra/clipboard';
import { TmuxTransport } from '../../infra/transport/TmuxTransport';
import { useAppRuntime, useAppSelector } from '../../machines/appHooks';
import { failureText } from '../../machines/actors/failureText';
import { Modal } from '../Modal';
import type { ClipboardReport } from './copyAppState';

/** How many of the latest actions the preview takes. */
const LAST_ACTIONS = 20;

/** What the dialog says when traces are off and nothing was traced: off is the default. */
export const TRACES_OFF_HINT =
  'Traces are off, so there is nothing to copy yet. Turn on Debug ▸ Enable Traces, do what went wrong again, then open Copy Trace… once more.';

type Slice = { text: string; lines: number } | { error: string } | null;

export function CopyTraceDialog({
  onClose,
  report,
}: {
  onClose: () => void;
  report: ClipboardReport;
}) {
  const runtime = useAppRuntime();
  const tracing = useAppSelector((ctx) => ctx.traceSettings?.enabled ?? false);
  const [slice, setSlice] = useState<Slice>(null);
  useEffect(() => {
    let current = true;
    const ask = Effect.gen(function* () {
      const transport = yield* TmuxTransport;
      return yield* transport.call('get_trace_share', { last: LAST_ACTIONS });
    });
    // The exit, not a rejected promise: a rejection's message is Effect's
    // generic "An error has occurred", never the backend's reason.
    void runtime.runPromiseExit(ask).then((exit) => {
      if (!current) return;
      if (Exit.isSuccess(exit)) setSlice(exit.value);
      else {
        const why = failureText(exit.cause);
        if (why !== null) setSlice({ error: why });
      }
    });
    return () => {
      current = false;
    };
  }, [runtime]);

  const text = slice && 'text' in slice ? slice.text : '';
  const copy = () => {
    void writeClipboard(text, null).then((ok) =>
      ok
        ? report.onCopied('Copied the redacted trace: check it before you share it')
        : report.onFailed('Clipboard write failed'),
    );
    onClose();
  };

  return createPortal(
    <Modal open title="Copy Trace" width={640} onClose={onClose}>
      <p className="app-menu-dialog-text">
        The last {LAST_ACTIONS} actions, redacted: session names, paths, error text and command
        arguments are replaced by placeholders. This is exactly what will be copied.
      </p>
      {slice === null && <p className="app-menu-dialog-text">Reading the trace…</p>}
      {slice && 'error' in slice && (
        <p className="app-menu-dialog-text" data-testid="trace-share-problem">
          {tracing ? slice.error : TRACES_OFF_HINT}
        </p>
      )}
      {slice && 'text' in slice && (
        <pre className="trace-share-preview" data-testid="trace-share-preview">
          {slice.text || '(no actions traced yet)'}
        </pre>
      )}
      <div className="app-menu-dialog-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" disabled={!text} onClick={copy}>
          Copy {slice && 'lines' in slice ? `${slice.lines} lines` : ''}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
