/**
 * Where a preview's bytes come from: `read_preview` and `stagePreview` on the
 * app's transport, answered straight to the widget rather than through the
 * machine (see `AppRuntimeContext`).
 */

import { useMemo } from 'react';
import { Effect, Schema } from 'effect';
import { TmuxTransport } from '../../../infra/transport/TmuxTransport';
import {
  formatAdapterError,
  ProtocolError,
  type AdapterError,
} from '../../../infra/transport/AdapterError';
import { useAppRuntime } from '../../../machines/appHooks';
import { PageMethod, PreviewData, PreviewDocument, PreviewResource } from '../../../domain/preview';
import type { PaneId } from '../../../domain/ids';

export interface PreviewSource {
  readDocument(): Promise<PreviewDocument>;
  /** A resource by its document-relative path (`previewResourcePath`). */
  readResource(path: string): Promise<PreviewResource>;
  /** The page's data file, as its JSON text; rejects while the file is missing, broken or too big. */
  readData(): Promise<string>;
  /** The methods the page declares in its plugin's manifest; none for a page without any. */
  readMethods(): Promise<readonly PageMethod[]>;
  /** Run a method; `json` is one JSON object (16 KiB at most). Resolves when its command ends with status 0, else rejects with why. */
  callMethod(method: string, json: string): Promise<void>;
  /** Stage the page for the pane's frame; the URL to load it from. */
  stagePage(html: string): Promise<string>;
}

/** `answer` if it is what `schema` describes; else a protocol error saying `reason`. */
const checked = <A, I>(
  reason: string,
  schema: Schema.Schema<A, I>,
  answer: unknown,
): Effect.Effect<A, ProtocolError> =>
  Schema.is(schema)(answer)
    ? Effect.succeed(answer)
    : Effect.fail(new ProtocolError({ reason, raw: answer }));

export function usePreviewSource(paneId: PaneId): PreviewSource {
  const runtime = useAppRuntime();
  return useMemo(() => {
    const run = <A>(program: (t: typeof TmuxTransport.Service) => Effect.Effect<A, AdapterError>) =>
      runtime.runPromise(
        Effect.flatMap(TmuxTransport, program).pipe(
          Effect.mapError((e) => new Error(formatAdapterError(e))),
        ),
      );
    /** `read_preview`, whose answer must be the kind of read asked for. */
    const read = <A, I>(schema: Schema.Schema<A, I>, path?: string) =>
      run((t) =>
        t
          .call('read_preview', path === undefined ? { paneId } : { paneId, path })
          .pipe(
            Effect.flatMap((answer) =>
              checked('read_preview answered another kind of read', schema, answer),
            ),
          ),
      );
    return {
      readDocument: () => read(PreviewDocument),
      readResource: (path: string) => read(PreviewResource, path),
      readData: () =>
        run((t) =>
          t.call('read_preview_data', { paneId }).pipe(
            Effect.flatMap((answer) =>
              checked('read_preview_data answered something else', PreviewData, answer),
            ),
            Effect.map((data) => data.json),
          ),
        ),
      readMethods: () =>
        run((t) =>
          t
            .call('pane_methods', { paneId })
            .pipe(
              Effect.flatMap((answer) =>
                checked('pane_methods answered something else', Schema.Array(PageMethod), answer),
              ),
            ),
        ),
      callMethod: (method: string, json: string) =>
        run((t) => t.call('call_page_method', { paneId, method, args: json }).pipe(Effect.asVoid)),
      stagePage: (html: string) => run((t) => t.stagePreview(paneId, html)),
    };
  }, [runtime, paneId]);
}
