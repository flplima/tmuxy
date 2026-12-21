import { realId, type PaneId, type WindowId } from './ids';
import { EXTENDED_KEY_MODE, keyRuns } from './keyModes';
import type { PanelCwd, PanelPlacement } from './panelTypes';
import { asciiJson, tmuxDoubleQuoted, withoutControls } from './textEscapes';
import { CUSTOMIZE_TAB_NAME, CUSTOMIZE_WIDGET_NAME } from './paneWidget';
import { isPluginName } from './plugins';
import { FLOAT_WINDOW_OPTIONS, shellWordInRunShell } from './floatCommands';
// PASTE_BUFFER: named, so a paste never replaces the buffer the user last
// yanked, and dropped again once pasted.
import {
  CLI_PATH,
  CUSTOMIZE_WIDGET,
  OWN_SHELL_IN_FRONT,
  PANE_OPTIONS,
  PANE_PREVIEWS,
  PASTE_BUFFER,
  SCRIPT_EFFECT_TAGS,
  SCRIPTS_DIR,
  SHELL_HOLDS_TERMINAL,
  STASH_SESSION,
} from './tmuxyConstants.gen';

const LITERAL_CHUNK_SIZE = 500;

/**
 * Free text as one tmux argument, single-quoted (`it's` → `'it'\''s'`).
 *
 * Control mode reads one command per line, and nothing escapes inside single
 * quotes: a newline in a name or a title would end the command there and run
 * the rest as tmux commands of its own. Text holding any control character
 * goes double-quoted instead, every unsafe byte an octal escape.
 */
export function quote(text: string): string {
  if (hasControlCharacter(text)) return tmuxDoubleQuoted(text);
  return "'" + text.replace(/'/g, "'\\''") + "'";
}

function hasControlCharacter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/**
 * Free text as the first operand of a tmux command, after `--`.
 *
 * tmux reads a command's options until the first word that does not start
 * with a dash, or until `--`. Free text standing where the operand goes (a
 * paste, typed text, a window's new name) that starts with a dash (`-1`,
 * `--help`) is read as flags instead, and tmux refuses the whole command
 * ("unknown flag -1"). Every command that takes free text as its first
 * operand spells it through here; `freeText.test.ts` runs every op with such
 * text through a model of tmux's option parser. A flag's own argument
 * (`-n name`, `-T title`) needs none: tmux takes the next word whole.
 */
export function operand(text: string, quoted: (text: string) => string = quote): string {
  return `-- ${quoted(text)}`;
}

/**
 * Text that tmux format-expands before using it (a window's or session's new
 * name, a pane title), with every `#` doubled so it comes back as itself: a
 * `#(…)` would otherwise run and a `#{…}` or `#S` be replaced. All but a run
 * of `#` just before a `[`: tmux leaves a style (`#[…]`) as it is, however
 * many `#` open it. The rule of `format_literal` in `tmuxy-core/src/argv.rs`.
 */
export function formatLiteral(text: string): string {
  return text.replace(/#+(\[)?/g, (run, style: string | undefined) => (style ? run : run + run));
}

export function target(name: string): string {
  return /^[\w.@%:-]+$/.test(name) ? name : quote(name);
}

/**
 * Where typed input goes: a pane id as it is, or — before the client knows a
 * pane — the session of that name alone, at its active pane (`=name:`). A
 * bare name is tried as a window of the current session first, then as the
 * session it names or is the prefix of: another session than the one meant
 * (X8 in docs/INVARIANTS.md).
 */
export function inputTarget(to: string): string {
  return target(/^%\d+$/.test(to) ? to : `=${to}:`);
}

/**
 * A session named as a target-session: `=name`, that session alone. A bare
 * name is tried as a window of the current session first, then as a session
 * it names or is the prefix of (X8 in docs/INVARIANTS.md).
 */
export function sessionTarget(name: string): string {
  return target(`=${name}`);
}

export function script(name: string, ...args: Array<string | number>): string {
  return `run-shell "${[`${SCRIPTS_DIR}/${name}`, ...args].join(' ')}"`;
}

/** Where the `agent-revive --mark` check leaves its answer on a pane. */
const REVIVABLE_OPTION = '@tmuxy-revivable';

/**
 * The read that follows a `CheckRevive` op: the answer revive's check left
 * on the pane, `ok` or nothing. A query only reads, so the check itself runs
 * as an op first; tmux answers a client's commands in order.
 */
export function reviveCheckQuery(paneId: string): string {
  return `show-options -pqv -t ${paneId} ${REVIVABLE_OPTION}`;
}

/**
 * What the backend must know of a script run: `settle` for a script that takes
 * several tmux steps (the clients see only where it lands), `relist-windows`
 * for one that writes `@tmuxy-*` options tmux never announces. The marker is
 * the first word of the line `run-shell` hands the shell — an environment
 * assignment the script ignores — and the essentials aliases' bodies carry
 * the same word, so the monitor reads one marker whoever sent the command.
 */
export type ScriptEffect = keyof typeof SCRIPT_EFFECT_TAGS;

export function scriptWith(
  effect: ScriptEffect,
  name: string,
  ...args: Array<string | number>
): string {
  return `run-shell "${[SCRIPT_EFFECT_TAGS[effect], `${SCRIPTS_DIR}/${name}`, ...args].join(' ')}"`;
}

/**
 * A read of every pane of every session on the server, one line per pane in
 * `format` (a query, not an op: it changes nothing).
 */
export function listEveryPane(format: string): string {
  return `list-panes -a -F '${format}'`;
}

/** A shell command line as one `run-shell` argument; run-shell expands `#` first. */
export function runShell(command: string): string {
  return `run-shell ${quote(command.replace(/#/g, '##'))}`;
}

export function list(commands: ReadonlyArray<string>): string {
  return commands.join(' \\; ');
}

/**
 * The pin a binding is prefixed with so it runs where the user is looking:
 * the window (which is what steers tmux's current target), then the pane.
 */
export function pinPrefix(windowId: WindowId | null, paneId: PaneId | null): string {
  const pins = [
    ...(windowId ? [`select-window -t ${windowId}`] : []),
    ...(paneId ? [`select-pane -t ${paneId}`] : []),
  ];
  return list([...pins, '']);
}

/** Non-empty while a pane of the window is tagged as the Customize widget. */
const HOLDS_CUSTOMIZE = `#{P:#{?#{==:#{${PANE_OPTIONS.widget}},${CUSTOMIZE_WIDGET_NAME}},1,}}`;
const NO_CUSTOMIZE_PANE = `#{==:#{W:${HOLDS_CUSTOMIZE}},}`;

/**
 * The Customize tab's own `automatic-rename-format`: Customize while it holds
 * the widget's pane, else the format every other tab has. `set-option -F`
 * puts that one in now; the `##` survive it as the `#` tmux reads on rename.
 */
const CUSTOMIZE_TAB_FORMAT = `##{?${HOLDS_CUSTOMIZE.replace(/#/g, '##')},${CUSTOMIZE_TAB_NAME},#{automatic-rename-format}}`;

/**
 * The Customize widget in a new tab, split from `splitFrom` and broken out
 * (`new-window` crashes tmux 3.5a). One a session, decided by tmux: a `tmuxy
 * ui run` reaches every client, and the second of two that found none checks
 * after the first's pane is tagged. So the pane is tagged as it is made,
 * before its widget tags it again, and given the word a restore runs it by
 * (`session_snapshot::CUSTOMIZE_WIDGET`). The tab is not named, which would
 * keep the name after the pane leaves: tmux's automatic rename names it.
 */
export function customizeTab(splitFrom: PaneId | null): string {
  const from = realId(splitFrom) ? ` -t ${splitFrom}` : '';
  const run = quote(CUSTOMIZE_WIDGET);
  const make = [
    `split-window${from} ${run}`,
    `set-option -p ${PANE_OPTIONS.widget} ${CUSTOMIZE_WIDGET_NAME}`,
    `set-option -p ${PANE_OPTIONS.restore} ${run}`,
    'break-pane',
    `set-option -wF automatic-rename-format '${CUSTOMIZE_TAB_FORMAT}'`,
    'set-option -w automatic-rename on',
  ];
  return `if-shell -F '${NO_CUSTOMIZE_PANE}' { ${make.join(' ; ')} }`;
}

/** Quote a key name that contains tmux parser syntax (`M-;`, `M-'`, `M-\`, `M-{`). */
const safeKeyName = (name: string): string => (/['"\\;{}]/.test(name) ? quote(name) : name);

/** Keys typed into `to`; one tmux sends only in an extended key mode goes by the pane's (`keyModes.ts`). */
export function typedKeys(to: string, keys: string): string {
  const send = (names: string) =>
    `send-keys -t ${to} ${names.startsWith('-') ? names : names.split(' ').map(safeKeyName).join(' ')}`;
  const runs = keyRuns(keys).map(({ keys: names, standard }) =>
    standard === null
      ? send(names)
      : `if-shell -F -t ${to} '${EXTENDED_KEY_MODE}' { ${send(names)} } { ${send(standard)} }`,
  );
  return list(runs);
}

/**
 * The command lines that type `text` into `to` literally, one per line.
 *
 * Control mode reads one command per line, so a newline inside a quoted
 * literal would end the `send-keys` there and run the rest of the text as tmux
 * commands of its own — `run-shell` included.
 *
 * The text goes as an `operand`: fast typing batches `"line-$i"` so that one
 * send starts with `-$`, which tmux would otherwise read as flags.
 *
 * `to` is a pane id, or — before the client knows one — the session name,
 * which goes through `inputTarget`.
 */
export function literalText(to: string, text: string): string {
  const at = inputTarget(to);
  const lines = text.split(/\r?\n/);
  const commands: string[] = [];
  lines.forEach((line, i) => {
    // By characters, not UTF-16 units: a chunk boundary inside a surrogate
    // pair sent each half alone, and tmux typed two U+FFFD for one emoji.
    const chars = Array.from(line);
    for (let j = 0; j < chars.length; j += LITERAL_CHUNK_SIZE) {
      const chunk = chars.slice(j, j + LITERAL_CHUNK_SIZE).join('');
      commands.push(`send-keys -t ${at} -l ${operand(chunk)}`);
    }
    if (i < lines.length - 1) commands.push(`send-keys -t ${at} Enter`);
  });
  return commands.join('\n');
}

/**
 * The command lines that paste `text` into `to` the way a terminal pastes.
 *
 * The text is staged in a tmux buffer and delivered with `paste-buffer -p`,
 * which wraps it in the bracketed-paste markers when the program in the pane
 * asked for them (`?2004h`) and sends it bare, each newline a Return, when it
 * did not. tmux decides from the pane's own mode, so the client tracks none of
 * it, and the paste reaches the pane in one write. Typed line by line instead
 * (`literalText`), a shell, an editor or an agent's TUI ran the first line the
 * moment its newline arrived and took the rest as fresh input.
 *
 * Control characters are removed (`withoutControls`) so a clipboard cannot
 * close the paste early and have what follows read as typed keys. A carriage
 * return is kept: tmux sends each newline as one, so a lone `\r` reaches the
 * pane as the Return it already was.
 *
 * Text follows `synchronize-panes` through `paste-synced`. Attachment paths
 * are pasted into a single pane.
 */
export function pastedText(to: string, text: string, singlePane = false): string {
  const commands = staged(PASTE_BUFFER, text);
  if (commands.length === 0) return '';
  commands.push(pasteBufferInto(to, singlePane));
  return commands.join('\n');
}

/**
 * `text` put in tmux buffer `buffer`, control characters dropped, in chunks.
 * Every chunk is an `operand`: a later one may start with a dash as well.
 */
function staged(buffer: string, text: string): string[] {
  const chars = Array.from(withoutControls(text).replace(/\r\n/g, '\n'));
  const commands: string[] = [];
  for (let i = 0; i < chars.length; i += LITERAL_CHUNK_SIZE) {
    const chunk = chars.slice(i, i + LITERAL_CHUNK_SIZE).join('');
    const append = i === 0 ? '' : '-a ';
    commands.push(`set-buffer ${append}-b ${buffer} ${operand(chunk, tmuxDoubleQuoted)}`);
  }
  return commands;
}

/** Ctrl+C at what looks like an empty prompt: EOF to a pane's own shell at its line editor, the interrupt to anything else. */
export function interruptOrEof(pane: PaneId): string {
  const key = (name: string) => `{ send-keys -t ${pane} ${name} }`;
  return `if-shell -F -t ${pane} '${OWN_SHELL_IN_FRONT}' { if-shell -t ${pane} '${SHELL_HOLDS_TERMINAL}' ${key('C-d')} ${key('C-c')} } ${key('C-c')}`;
}

/**
 * A JSON line typed into the preview in pane `to`, and Enter: what a markdown
 * form control or a page's `tmuxy.emit` says to the widget, which reads it on
 * its input. A page is untrusted, and a pane whose widget has ended is a
 * shell, which would run the line. So the line is staged, and pasted only if
 * tmux, in the same command list, finds the pane still previewing; else the
 * staged line is dropped. The line goes as printable ASCII, its Enter as the
 * paste's own carriage return (a `send-keys Enter` would reach every pane of
 * a synchronized window), to that pane alone.
 */
export const PREVIEW_LINE_MAX_BYTES = 16 * 1024;

export function previewLine(to: PaneId, json: string): string {
  if (!/^%\d+$/.test(to)) return '';
  const line = asciiJson(json);
  if (line.length > PREVIEW_LINE_MAX_BYTES) return '';
  const buffer = `tmuxy-preview-${to.slice(1)}`;
  const commands = staged(buffer, `${line}\n`);
  const send = `paste-buffer -d -b ${buffer} -t ${to}`;
  const refuse = `delete-buffer -b ${buffer}`;
  commands.push(`if-shell -F -t ${to} '${PANE_PREVIEWS}' { ${send} } { ${refuse} }`);
  return commands.join('\n');
}

/**
 * The staged paste delivered to `to`, or to every synchronized pane of its
 * window. Only a pane id goes into the script's command line, which a shell
 * reads: the fallback target, a session name, could be anything at all.
 */
export function pasteBufferInto(to: string, singlePane = false): string {
  const single = `paste-buffer -p -d -b ${PASTE_BUFFER} -t ${inputTarget(to)}`;
  if (singlePane || !/^%\d+$/.test(to)) return single;
  const synced = script('paste-synced', to, PASTE_BUFFER);
  return `if-shell -F -t ${to} '#{pane_synchronized}' '${synced}' '${single}'`;
}

/** One mouse event as SGR reports it: the button code, a 1-based cell, press or release. */
export interface MouseReport {
  readonly button: number;
  readonly x: number;
  readonly y: number;
  readonly release: boolean;
}

/** SGR adds 32 to the button code of a report that is the pointer moving. */
export const isMouseMotion = (report: MouseReport): boolean =>
  !report.release && (report.button & 32) !== 0;

/**
 * SGR mouse reports as the hex bytes of one `send-keys -H`, the one reliable
 * way in: tmux ≥ 3.7 consumes mouse sequences pasted through a buffer, and
 * `-l` literals are format-expanded (see docs/TMUX.md).
 */
export function mouseReports(paneId: PaneId, reports: ReadonlyArray<MouseReport>): string {
  const seq = reports
    .map((r) => `\x1b[<${r.button};${r.x};${r.y}${r.release ? 'm' : 'M'}`)
    .join('');
  const hex = Array.from(seq, (ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join(' ');
  return `send-keys -t ${paneId} -H ${hex}`;
}

/**
 * The `split-window ; break-pane ; set-option` list that creates a sidebar
 * column's window running `run` (the default shell when `null`) and tags it
 * in one shot. The window is named by its fixed, unique name, so the list
 * never depends on the client's copy of the indices, which go stale for a
 * beat whenever a window closes. `splitFrom` is the pane to split, so the new
 * pane is born beside what the user sees rather than wherever tmux happens to
 * be; without one (or with a placeholder), tmux's current pane.
 */
/** Window type option (`@tmuxy-window-type`); tabs carry no marker. */
const WINDOW_TYPE_OPT = '@tmuxy-window-type';

export function sidebarWindowCommand(
  side: 'left' | 'right',
  name: string,
  run: string | null,
  splitFrom: PaneId | null,
  panel?: { readonly startDir: string; readonly tag: string },
): string {
  const from = `${realId(splitFrom) ? ` -t ${splitFrom}` : ''}${panel?.startDir ?? ''}`;
  return list([
    // A panel's command is the user's: after `--`, so a leading dash is no flag.
    run === null
      ? `split-window${from}`
      : `split-window${from} ${panel ? operand(run) : quote(run)}`,
    `break-pane -d -n ${name}`,
    // The window's only pane: the panel it runs, so a switch can park it.
    ...(panel ? [`set-option -p -t :${name} @tmuxy-panel ${quote(panel.tag)}`] : []),
    `set-option -w -t :${name} ${WINDOW_TYPE_OPT} sidebar-${side}`,
  ]);
}

export function openFloat(op: {
  readonly command: readonly string[];
  readonly splitFrom: PaneId | null;
}): string {
  const caller = op.splitFrom && /^%\d+$/.test(op.splitFrom) ? `TMUX_PANE=${op.splitFrom} ` : '';
  return (
    `run-shell -b "${caller}\\"${CLI_PATH}\\" pane float --detach ` +
    `${op.command.map((w) => shellWordInRunShell(w, quote)).join(' ')} >/dev/null 2>&1"`
  );
}

/** Unset all float window options on `windowId` and select it as a regular tab. */
export function floatToTab(windowId: WindowId): string {
  return list([
    `set-option -u -w -t ${windowId} ${WINDOW_TYPE_OPT}`,
    ...FLOAT_WINDOW_OPTIONS.map((tag) => `set-option -u -w -t ${windowId} ${tag}`),
    `select-window -t ${windowId}`,
  ]);
}

export const NAV_WORD = { L: 'left', R: 'right', U: 'up', D: 'down' } as const;

/**
 * `tmuxy plugin action` for a menu item, in the background with its output
 * dropped: a `run-shell -b` that prints opens a view mode on the pane. A
 * launch that fails says so on the status line itself (`--trigger menu`).
 *
 * Every word is checked against the alphabet the server accepts, since the
 * line is a shell's: an inventory entry that is not one is never sent. The
 * path is quoted for the shell, as a data dir may hold a space.
 */
export function pluginAction(op: {
  readonly plugin: string;
  readonly action: string;
  readonly paneId: PaneId;
  readonly token: string | null;
}): string {
  const valid =
    isPluginName(op.plugin) &&
    isPluginName(op.action) &&
    /^%\d+$/.test(op.paneId) &&
    (op.token === null || /^[0-9a-f]{32}$/.test(op.token));
  if (!valid) return `display-message ${quote('tmuxy: not a plugin action')}`;
  const token = op.token === null ? '' : ` --token ${op.token}`;
  return (
    `run-shell -b "\\"${CLI_PATH}\\" plugin action ${op.plugin}:${op.action}` +
    ` --pane ${op.paneId} --trigger menu${token} >/dev/null 2>&1"`
  );
}

/** tmux's own version, for the bug report snippet: a read, run as a query. */
export const TMUX_VERSION_QUERY = "display-message -p '#{version}'";

/** `format` expanded by tmux for `paneId`, as the query's answer. The user's text may start with a dash. */
export function expandFormat(paneId: PaneId, format: string): string {
  return `display-message -p -t ${paneId} ${operand(format)}`;
}

/** `split-window`'s start directory for `cwd`, a format tmux expands. */
export function panelStartDir(cwd: PanelCwd): string {
  return cwd === 'config' ? ` -c ${quote('#{@tmuxy-config-dir}')}` : '';
}

/**
 * Park the column's pane, bring the panel's in: swap a parked one (`-d` keeps
 * the current window), or split a new one and break the old into the stash.
 */
export function panelPlacementCommands(p: PanelPlacement): string[] {
  const commands: string[] = [];
  if (p.currentKey !== null) {
    commands.push(`set-option -p -t ${p.current} @tmuxy-panel ${quote(p.currentKey)}`);
  }
  if (p.parked) {
    commands.push(`swap-pane -d -s ${p.parked} -t ${p.current}`);
    return commands;
  }
  if (p.makeStash) commands.push(`new-session -d -s ${STASH_SESSION} -n stash -x 80 -y 24`);
  const split = `split-window -d -t ${p.current}${panelStartDir(p.run.cwd)}`;
  commands.push(p.run.command === null ? split : `${split} ${operand(p.run.command)}`);
  commands.push(`break-pane -d -s ${p.current} -t =${STASH_SESSION}:`);
  commands.push(`set-option -p -t ${p.windowId} @tmuxy-panel ${quote(p.key)}`);
  return commands;
}

/** Enter copy mode; `-u` opens it a page up, as tmux's stock `prefix PageUp` does. */
export function enterCopyMode(op: { paneId: PaneId | null; pageUp?: boolean }): string {
  return `copy-mode${op.pageUp ? ' -u' : ''}${op.paneId ? ` -t ${op.paneId}` : ''}`;
}
