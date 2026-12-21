/**
 * `read_preview` for the in-browser guests, which have no server to read the
 * guest's files: tmux does it, under the same rules `tmuxy_core::preview`
 * applies. tmux names the file a pane may preview (`@tmuxy-pane-widget`,
 * `@tmuxy-pane-preview`, written by `tmuxy-widget-preview`), and a run-shell
 * reads it — the document, or a resource it links that stays in its folder
 * (`previewResourcePath`). Symlinks are not resolved as the server resolves
 * them: the guest is the visitor's own machine, holding nothing but itself.
 *
 * A guest is slow, a loaded visitor's machine slower: tmux answering past
 * the core's reply timeout is not tmux refusing, so a read that timed out is
 * asked again. Read as an empty answer, it was "not a preview", or an empty
 * document, and the widget, which asks once a rev, kept that for good.
 *
 * A markdown document renders in the app. A page needs a frame loading it
 * from a URL served under its own sandboxing policy, which only a server can
 * stage, so a page preview is refused with that reason rather than left
 * reading forever.
 */
import type { CommandFailure } from '../../../../domain/wire';
import { runShell } from '../../../../domain/commandHelpers';
import {
  previewKind,
  previewResourcePath,
  type PreviewDocument,
  type PreviewResource,
} from '../../../../domain/preview';
import { isPaneId } from '../../../../domain/ids';
import { REPLY_TIMED_OUT } from '../../../../domain/tmuxyConstants.gen';
import type { Reply } from './controlMode';

/** `GuestEngine.ask`. */
type Ask = (command: string) => Promise<Reply>;

const MIME: Record<string, string> = {
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

function refused(error: string): CommandFailure {
  return { error, kind: 'forbidden' };
}

/** tmux's answer to `command`, however long the guest takes to give it. */
async function answer(ask: Ask, command: string): Promise<Reply> {
  for (;;) {
    const reply = await ask(command);
    if (reply.error !== REPLY_TIMED_OUT) return reply;
  }
}

/**
 * A run-shell's output; its failure rejects the read.
 *
 * When a run-shell times out, tmux does not cancel it: it is still running in
 * the control client's FIFO queue. Sending another run-shell at once queues a
 * second fork behind it and burns the retry's reply window waiting on the
 * first, turning a transient burst into a cascade of timeouts. Waiting for a
 * cheap `display-message` barrier lets the timed-out run-shell finish first,
 * so the retry starts into an empty queue with a full reply window.
 */
async function shell(ask: Ask, command: string): Promise<string> {
  const cmd = runShell(command);
  for (;;) {
    const reply = await ask(cmd);
    if (reply.error === null) return reply.output;
    if (reply.error !== REPLY_TIMED_OUT) {
      throw { error: reply.error, kind: 'tmux' } satisfies CommandFailure;
    }
    const drained = await answer(ask, 'display-message -p synced');
    if (drained.error !== null) {
      throw { error: drained.error, kind: 'tmux' } satisfies CommandFailure;
    }
  }
}

/** POSIX `sh -c` single-quoting, distinct from tmux command-line quoting. */
function shSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * The bytes a run-shell reads at a time. A relayed run-shell hands its output
 * back as one shell argument (tmuxy-core `monitor_core::run_shell`), which
 * Linux caps at 128 KiB; this much is 64,000 characters of base64.
 */
const CHUNK_BYTES = 48_000;

async function readBase64(ask: Ask, file: string): Promise<string> {
  let data = '';
  for (let skip = 0; ; skip++) {
    const read = `dd if=${shSingleQuote(file)} bs=${CHUNK_BYTES} skip=${skip} count=1 2>/dev/null | base64`;
    const chunk = (await shell(ask, read)).replace(/\s+/g, '');
    data += chunk;
    if (chunk.length < (CHUNK_BYTES / 3) * 4) return data;
  }
}

export async function readGuestPreview(
  ask: Ask,
  paneId: string,
  path: string | undefined,
): Promise<PreviewDocument | PreviewResource> {
  if (!isPaneId(paneId)) throw refused('this pane is not showing a preview');
  const tags = await answer(
    ask,
    ['@tmuxy-pane-widget', '@tmuxy-pane-preview', '@tmuxy-pane-preview-net']
      .map((option) => `display-message -p -t ${paneId} '#{${option}}'`)
      .join(' ; '),
  );
  const [widget = '', document = '', net = ''] = (tags.error === null ? tags.output : '')
    .split('\n')
    .map((line) => line.trim());
  if (widget !== 'preview' || !document.startsWith('/') || /[\r\n\0]/.test(document)) {
    throw refused('this pane is not showing a preview');
  }

  if (path === undefined) {
    const kind = previewKind(document);
    if (!kind) throw refused('a preview shows an .html or .md file, nothing else');
    if (kind === 'html') {
      throw refused("a page preview needs tmuxy's server, which this in-browser demo runs without");
    }
    return {
      kind,
      name: document.slice(document.lastIndexOf('/') + 1),
      text: await shell(ask, `cat -- ${shSingleQuote(document)}`),
      net: net === '1',
    };
  }

  const relative = previewResourcePath(path);
  if (!relative) throw refused('not a file this preview may read');
  const file = document.slice(0, document.lastIndexOf('/') + 1) + relative;
  return {
    mime:
      MIME[relative.slice(relative.lastIndexOf('.') + 1).toLowerCase()] ??
      'application/octet-stream',
    data: await readBase64(ask, file),
  };
}
