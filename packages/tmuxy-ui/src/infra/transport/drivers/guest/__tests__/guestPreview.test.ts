/** The query here plays tmux. */
import { describe, expect, it } from 'vitest';
import { readGuestPreview } from '../guestPreview';
import { REPLY_TIMED_OUT } from '../../../../../domain/tmuxyConstants.gen';

const ok = (output: string) => ({ output, error: null });

/**
 * tmux, answering the preview tags with `tags` and run-shell with `files`;
 * the first command of each kind in `slow` times out in the core instead.
 */
function tmux(tags: string, files: Record<string, string>, slow: string[] = []) {
  const asked: string[] = [];
  const late = new Set(slow);
  const query = async (command: string) => {
    asked.push(command);
    const kind = command.split(' ')[0];
    if (late.delete(kind)) return { output: '', error: REPLY_TIMED_OUT };
    if (command.startsWith('display-message')) return ok(tags);
    const file = Object.keys(files).find((path) => command.includes(path));
    return ok(file ? files[file] : '');
  };
  return { query, asked };
}

describe('readGuestPreview', () => {
  it('reads the markdown document tmux says the pane previews', async () => {
    const { query, asked } = tmux('preview\n/root/notes/a.md\n', {
      '/root/notes/a.md': '# Title\n\nhello',
    });
    await expect(readGuestPreview(query, '%3', undefined)).resolves.toEqual({
      kind: 'markdown',
      name: 'a.md',
      text: '# Title\n\nhello',
      net: false,
    });
    expect(asked[0]).toContain("display-message -p -t %3 '#{@tmuxy-pane-preview}'");
    expect(asked[1]).toBe("run-shell 'cat -- '\\''/root/notes/a.md'\\'''");
  });

  it('reads a resource beside the document, in base64', async () => {
    const { query } = tmux('preview\n/root/notes/a.md\n', {
      '/root/notes/img/x.png': 'iVBO\nRw0K\n',
    });
    await expect(readGuestPreview(query, '%3', 'img/x.png')).resolves.toEqual({
      mime: 'image/png',
      data: 'iVBORw0K',
    });
  });

  it('reads a resource larger than one shell argument a chunk at a time', async () => {
    const full = 'A'.repeat(64_000);
    const asked: string[] = [];
    const query = async (command: string) => {
      asked.push(command);
      if (command.startsWith('display-message')) return ok('preview\n/root/notes/a.md\n');
      return ok(command.includes('skip=0 ') ? full : 'QUJD\n');
    };
    await expect(readGuestPreview(query, '%3', 'big.png')).resolves.toEqual({
      mime: 'image/png',
      data: `${full}QUJD`,
    });
    expect(asked.slice(1).map((c) => /skip=(\d+)/.exec(c)?.[1])).toEqual(['0', '1']);
  });

  it('single-quotes shell arguments even when a path contains tabs and backticks', async () => {
    const tricky = "/root/notes/tab\t`id`$(whoami)'s.md";
    const { query, asked } = tmux(`preview\n${tricky}\n`, {
      [tricky]: 'safe',
    });
    await readGuestPreview(query, '%3', undefined);
    // Inside tmux's double-quoted run-shell argument, `/bin/sh` must still see
    // single quotes around the path so backticks and `$()` are inert.
    expect(asked[1]).toBe(
      "run-shell \"cat -- '/root/notes/tab\\011`id`\\044(whoami)'\\134''s.md'\"",
    );
  });

  it('asks again when the guest answers past the reply timeout, rather than reading nothing', async () => {
    const { query, asked } = tmux(
      'preview\n/root/notes/a.md\n',
      { '/root/notes/a.md': '# Title' },
      ['display-message'],
    );
    await expect(readGuestPreview(query, '%3', undefined)).resolves.toMatchObject({
      kind: 'markdown',
      text: '# Title',
    });
    expect(asked.map((c) => c.split(' ')[0])).toEqual([
      'display-message',
      'display-message',
      'run-shell',
    ]);
  });

  it('asks again for a document whose read timed out, rather than showing it empty', async () => {
    const { query, asked } = tmux(
      'preview\n/root/notes/a.md\n',
      { '/root/notes/a.md': '# Title' },
      ['run-shell'],
    );
    await expect(readGuestPreview(query, '%3', undefined)).resolves.toMatchObject({
      text: '# Title',
    });
    expect(asked.filter((c) => c.startsWith('run-shell'))).toHaveLength(2);
  });

  it('drains a timed-out run-shell with a barrier before retrying, avoiding a timeout cascade', async () => {
    // Models a FIFO tmux queue on a loaded guest: REPLY_TIMEOUT is 5000 ms, a
    // 3000 ms burst sits ahead of the first run-shell, and each run-shell takes
    // 4500 ms while a display-message barrier takes 20 ms. Re-sending run-shell
    // immediately at 5000 ms would queue behind the unfinished first one (which
    // finishes at 7500 ms) and time out again at 10000 ms, cascading for 6+ runs;
    // draining with display-message lets the retry start into an empty queue.
    const REPLY_TIMEOUT_MS = 5000;
    let now = 0;
    let queueFreeAt = 0;
    const asked: string[] = [];
    const query = async (command: string) => {
      asked.push(command);
      const isRunShell = command.startsWith('run-shell');
      const isTags = command.includes('@tmuxy-pane-widget');
      // A burst (e.g. a large terminal image on tab switch) arrives right after
      // the tags read and sits ahead of the first run-shell.
      if (isRunShell && asked.filter((c) => c.startsWith('run-shell')).length === 1) {
        queueFreeAt = now + 3000;
      }
      const duration = isRunShell ? 4500 : 20;
      const start = Math.max(now, queueFreeAt);
      const finish = start + duration;
      queueFreeAt = finish;
      if (finish - now >= REPLY_TIMEOUT_MS) {
        now += REPLY_TIMEOUT_MS;
        return { output: '', error: REPLY_TIMED_OUT };
      }
      now = finish;
      if (isTags) return ok('preview\n/root/notes/a.md\n');
      if (isRunShell) return ok('# Title');
      return ok('synced');
    };

    await expect(readGuestPreview(query, '%3', undefined)).resolves.toMatchObject({
      kind: 'markdown',
      text: '# Title',
    });
    expect(asked.map((c) => c.split(' ')[0])).toEqual([
      'display-message',
      'run-shell',
      'display-message',
      'run-shell',
    ]);
  });

  it('fails when the queue drain after a timed-out run-shell fails', async () => {
    const query = async (command: string) => {
      if (command.includes('@tmuxy-pane-widget')) return ok('preview\n/root/notes/a.md\n');
      if (command.startsWith('run-shell')) return { output: '', error: REPLY_TIMED_OUT };
      return { output: '', error: 'engine reset' };
    };
    await expect(readGuestPreview(query, '%3', undefined)).rejects.toMatchObject({
      kind: 'tmux',
      error: 'engine reset',
    });
  });

  it('fails the read when tmux refuses the run-shell', async () => {
    const query = async (command: string) =>
      command.startsWith('display-message')
        ? ok('preview\n/root/notes/a.md\n')
        : { output: '', error: 'no server' };
    await expect(readGuestPreview(query, '%3', undefined)).rejects.toMatchObject({
      kind: 'tmux',
      error: 'no server',
    });
  });

  it.each([
    ['a pane that is not previewing', '\n\n', undefined],
    ['a relative document path', 'preview\nnotes/a.md\n', undefined],
    ['a resource out of the document folder', 'preview\n/root/a.md\n', '../etc/passwd'],
    ['a page, which needs a server to stage it', 'preview\n/root/site/index.html\n', undefined],
  ])('refuses %s', async (_what, tags, path) => {
    const { query } = tmux(tags, {});
    await expect(readGuestPreview(query, '%3', path)).rejects.toMatchObject({ kind: 'forbidden' });
  });
});
