/**
 * `toTmuxCommand` is the only place the UI spells tmux syntax, so every op's
 * exact string is pinned here — what reaches tmux (and what the backend's
 * router and the demo engine pattern-match) cannot change without a test
 * saying so.
 */

import { describe, it, expect } from 'vitest';
import { renameSessionPrompt, renameWindowPrompt, TmuxOp, toTmuxCommand } from '../commands';
import { pinPrefix, quote } from '../commandHelpers';
import { OWN_SHELL_IN_FRONT, PANE_PREVIEWS, SHELL_HOLDS_TERMINAL } from '../tmuxyConstants.gen';
import { pid, wid } from '../../test/wire';

const RENUMBER = " \\; if-shell -F '#{renumber-windows}' 'move-window -r'";
const S = '$TMUXY_DATA_DIR/bin/tmuxy';

/** A paste's last line for %3: the pane alone, or every synchronized pane of its window. */
const PASTE_INTO_3 =
  "if-shell -F -t %3 '#{pane_synchronized}' " +
  `'run-shell "$TMUXY_DATA_DIR/bin/tmuxy/paste-synced %3 tmuxy-paste"' ` +
  "'paste-buffer -p -d -b tmuxy-paste -t %3'";

const cases: Array<[TmuxOp, string]> = [
  [TmuxOp.Split({ direction: 'vertical' }), 'split-window -h'],
  [TmuxOp.Split({ direction: 'horizontal' }), 'split-window -v'],
  [TmuxOp.Navigate({ direction: 'L', script: false }), 'select-pane -L'],
  [TmuxOp.Navigate({ direction: 'R', script: true }), 'tmuxy-nav-right'],
  [TmuxOp.SelectPane({ paneId: pid('%3') }), 'select-pane -t %3'],
  [TmuxOp.CyclePane({ windowId: null }), 'select-pane -t :.+'],
  [TmuxOp.CyclePane({ windowId: wid('@2') }), 'select-pane -t @2.+'],
  [TmuxOp.LastPane(), 'last-pane'],
  [
    TmuxOp.Swap({ sourcePaneId: pid('%1'), targetPaneId: pid('%2'), keepFocus: false }),
    'swap-pane -s %1 -t %2',
  ],
  [
    TmuxOp.Swap({ sourcePaneId: pid('%1'), targetPaneId: pid('%2'), keepFocus: true }),
    'swap-pane -d -s %1 -t %2',
  ],
  [TmuxOp.SwapAdjacent({ direction: 'U' }), 'swap-pane -U'],
  [TmuxOp.SwapAdjacent({ direction: 'D' }), 'swap-pane -D'],
  [TmuxOp.SwapMarked(), 'swap-pane'],
  [TmuxOp.JoinMarked(), 'join-pane'],
  [TmuxOp.MarkPane({ marked: true }), 'select-pane -m'],
  [TmuxOp.MarkPane({ marked: false }), 'select-pane -M'],
  [TmuxOp.BreakPane({ paneId: null }), 'break-pane'],
  [TmuxOp.BreakPane({ paneId: pid('%4') }), 'break-pane -s %4'],
  [TmuxOp.JoinPane({ paneId: pid('%4'), windowId: wid('@1') }), 'join-pane -s %4 -t @1'],
  [TmuxOp.KillPane({ paneId: null }), 'kill-pane'],
  [TmuxOp.KillPane({ paneId: pid('%4') }), 'kill-pane -t %4'],
  [TmuxOp.ZoomToggle({ paneId: null }), 'resize-pane -Z'],
  [TmuxOp.ZoomToggle({ paneId: pid('%4') }), 'resize-pane -t %4 -Z'],
  [
    TmuxOp.ResizePanes({
      steps: [
        { paneId: pid('%1'), direction: 'R', cells: 3 },
        { paneId: pid('%2'), direction: 'U', cells: 1 },
      ],
    }),
    'resize-pane -t %1 -R 3 \\; resize-pane -t %2 -U 1',
  ],
  [TmuxOp.SetPaneTitle({ paneId: pid('%4'), title: "Bob's" }), "select-pane -t %4 -T 'Bob'\\''s'"],
  [TmuxOp.ClearPane(), 'send-keys -R \\; send-keys C-l \\; clear-history'],
  [TmuxOp.PasteBuffer(), 'paste-buffer -p'],
  [TmuxOp.SendKeys({ target: pid('%3'), keys: 'C-c' }), 'send-keys -t %3 C-c'],
  // EOF only once tmux, then sh, find the pane's own shell at its line editor; C-c to anything else.
  [
    TmuxOp.InterruptOrEof({ paneId: pid('%3') }),
    `if-shell -F -t %3 '${OWN_SHELL_IN_FRONT}' { if-shell -t %3 '${SHELL_HOLDS_TERMINAL}' { send-keys -t %3 C-d } { send-keys -t %3 C-c } } { send-keys -t %3 C-c }`,
  ],
  [
    TmuxOp.PasteText({ target: pid('%3'), text: 'ls -la' }),
    `set-buffer -b tmuxy-paste -- "ls -la"\n${PASTE_INTO_3}`,
  ],
  [TmuxOp.SendKeys({ target: 'main', keys: 'Up' }), "send-keys -t '=main:' Up"],
  [TmuxOp.SendText({ target: pid('%3'), text: "it's" }), "send-keys -t %3 -l -- 'it'\\''s'"],
  // Text that starts with a dash stays text: without `--` tmux read `-$` (fast
  // typing batched the `-$` of `"line-$i"`) as flags and dropped it.
  [TmuxOp.SendText({ target: pid('%3'), text: '-$' }), "send-keys -t %3 -l -- '-$'"],
  [
    TmuxOp.SendMouse({
      paneId: pid('%3'),
      reports: [{ button: 0, x: 5, y: 2, release: false }],
    }),
    'send-keys -t %3 -H 1b 5b 3c 30 3b 35 3b 32 4d',
  ],
  [
    TmuxOp.SendMouse({
      paneId: pid('%3'),
      reports: [{ button: 64, x: 1, y: 1, release: true }],
    }),
    'send-keys -t %3 -H 1b 5b 3c 36 34 3b 31 3b 31 6d',
  ],
  // A press and its release in one command: the bytes of both, in order.
  [
    TmuxOp.SendMouse({
      paneId: pid('%3'),
      reports: [
        { button: 0, x: 5, y: 2, release: false },
        { button: 0, x: 5, y: 2, release: true },
      ],
    }),
    'send-keys -t %3 -H 1b 5b 3c 30 3b 35 3b 32 4d 1b 5b 3c 30 3b 35 3b 32 6d',
  ],
  [TmuxOp.EnterCopyMode({ paneId: null }), 'copy-mode'],
  [TmuxOp.EnterCopyMode({ paneId: pid('%3') }), 'copy-mode -t %3'],
  [TmuxOp.EnterCopyMode({ paneId: null, pageUp: true }), 'copy-mode -u'],
  [TmuxOp.EnterCopyMode({ paneId: pid('%3'), pageUp: true }), 'copy-mode -u -t %3'],
  [TmuxOp.CancelCopyMode({ paneId: pid('%3') }), 'send-keys -t %3 -X cancel'],
  // The question comes down first: the overlay is what the user is looking
  // at, so it goes as they choose, not once the waiting CLI sends the keys.
  // The answer carries the token of the question that was on screen.
  [
    TmuxOp.AnswerAsk({ paneId: pid('%3'), token: 't1', answer: 'yes' }),
    "set-option -pu -t %3 @tmuxy-ask \\; set-option -p -t %3 @tmuxy-ask-answer 't1:yes'",
  ],
  [TmuxOp.ClearPaneState({ paneId: pid('%3') }), 'set-option -pu -t %3 @tmuxy-pane-state'],
  [
    TmuxOp.AnswerOffer({ paneId: pid('%3'), command: "htop -d 5; echo 'done'", run: true }),
    "set-option -pu -t %3 @tmuxy-ask\nsend-keys -t %3 -l -- 'htop -d 5; echo '\\''done'\\'''\nsend-keys -t %3 Enter",
  ],
  [
    TmuxOp.AnswerOffer({ paneId: pid('%3'), command: 'htop', run: false }),
    'set-option -pu -t %3 @tmuxy-ask',
  ],

  [TmuxOp.NewWindow(), 'new-window'],
  [TmuxOp.SelectWindow({ target: wid('@2') }), 'select-window -t @2'],
  [TmuxOp.SelectWindow({ target: 3 }), 'select-window -t 3'],
  [TmuxOp.SelectWindow({ target: 'next' }), 'next-window'],
  [TmuxOp.SelectWindow({ target: 'previous' }), 'previous-window'],
  [TmuxOp.LastWindow(), 'last-window'],
  // A tab close sweeps the stash: a killed window's parked group members
  // get no `pane-died`, so nothing else would.
  [TmuxOp.KillWindow({ windowId: null }), `kill-window \\; run-shell "${S}/pane-group gc"`],
  [
    TmuxOp.KillWindow({ windowId: wid('@2') }),
    `kill-window -t @2 \\; run-shell "${S}/pane-group gc"`,
  ],
  [TmuxOp.RenameWindow({ target: null, name: 'logs' }), "rename-window -- 'logs'"],
  [TmuxOp.RenameWindow({ target: wid('@2'), name: "a'b" }), "rename-window -t @2 -- 'a'\\''b'"],
  [
    TmuxOp.MoveWindow({ windowId: wid('@3'), anchorId: wid('@1'), placement: 'before' }),
    `move-window -b -s @3 -t @1${RENUMBER}`,
  ],
  [
    TmuxOp.MoveWindow({ windowId: wid('@3'), anchorId: wid('@1'), placement: 'after' }),
    `move-window -a -s @3 -t @1${RENUMBER}`,
  ],
  [TmuxOp.SelectLayout({ layout: 'tiled' }), 'select-layout tiled'],
  [TmuxOp.SelectLayout({ layout: 'next' }), 'next-layout'],
  [TmuxOp.SelectLayout({ layout: 'previous' }), 'previous-layout'],
  [
    TmuxOp.SetWindowTag({ windowId: wid('@2'), tag: 'sidebar-rows', value: '9' }),
    'set-option -w -t @2 @tmuxy-sidebar-rows 9',
  ],
  [
    TmuxOp.SetWindowTag({ windowId: wid('@2'), tag: 'sidebar-hidden', value: null }),
    'set-option -u -w -t @2 @tmuxy-sidebar-hidden',
  ],

  [
    TmuxOp.GroupAdd({ pane: null }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group add #{pane_id} #{pane_width} #{pane_height}"`,
  ],
  [
    TmuxOp.GroupAdd({ pane: { paneId: pid('%3'), width: 80, height: 24 } }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group add %3 80 24"`,
  ],
  [
    TmuxOp.GroupClose({ paneId: pid('%3') }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group close %3"`,
  ],
  [
    TmuxOp.GroupSwitch({ clickedPaneId: pid('%3'), visiblePaneId: pid('%1') }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group switch %3"`,
  ],
  [
    TmuxOp.GroupStep({ direction: 'next', paneId: pid('%3') }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group next %3"`,
  ],
  [
    TmuxOp.GroupStep({ direction: 'prev', paneId: null }),
    `run-shell "TMUXY_EFFECT=settle ${S}/pane-group prev #{pane_id}"`,
  ],
  [TmuxOp.GroupMove({ paneId: pid('%3'), index: 2 }), `run-shell "${S}/pane-group move %3 2"`],
  [
    TmuxOp.GroupJoin({ paneId: pid('%3'), anchorPaneId: pid('%1'), index: 0 }),
    `run-shell "${S}/pane-group join %3 %1 0"`,
  ],
  [
    TmuxOp.GroupLeave({ paneId: pid('%3'), to: { kind: 'tab' } }),
    `run-shell "${S}/pane-group leave %3 --tab"`,
  ],
  [
    TmuxOp.GroupLeave({
      paneId: pid('%3'),
      to: { kind: 'beside', target: pid('%1'), side: 'left' },
    }),
    `run-shell "${S}/pane-group leave %3 --beside %1 left"`,
  ],
  [
    TmuxOp.GroupLeave({
      paneId: pid('%3'),
      to: { kind: 'beside', target: wid('@2'), side: 'right' },
    }),
    `run-shell "${S}/pane-group leave %3 --beside @2 right"`,
  ],

  [
    TmuxOp.OpenFloat({ command: ['tmuxy', 'session', 'connect'], splitFrom: pid('%1') }),
    'run-shell -b "TMUX_PANE=%1 \\"$TMUXY_DATA_DIR/bin/tmuxy-cli\\" pane float --detach ' +
      "'tmuxy' 'session' 'connect' >/dev/null 2>&1\"",
  ],
  // A word's quote escape, `$` and `#` are read once more by tmux's double
  // quotes and run-shell's format expansion: escaped for them, the shell gets
  // `it's`, `$HOME` and `#1` as text.
  [
    TmuxOp.OpenFloat({ command: ['echo', "it's", '$HOME', '#1'], splitFrom: null }),
    'run-shell -b "\\"$TMUXY_DATA_DIR/bin/tmuxy-cli\\" pane float --detach ' +
      "'echo' 'it'\\\\''s' '\\$HOME' '##1' >/dev/null 2>&1\"",
  ],
  // One Customize tab a session, tmux's check: tagged as it is made. Its tab
  // is named Customize by automatic rename, only while it holds the pane.
  [
    TmuxOp.OpenCustomize({ splitFrom: pid('%1') }),
    "if-shell -F '#{==:#{W:#{P:#{?#{==:#{@tmuxy-pane-widget},customize},1,}}},}' { " +
      "split-window -t %1 '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-customize' ; " +
      'set-option -p @tmuxy-pane-widget customize ; ' +
      "set-option -p @tmuxy-pane-restore '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-customize' ; " +
      'break-pane ; ' +
      "set-option -wF automatic-rename-format '##{?##{P:##{?##{==:##{@tmuxy-pane-widget},customize},1,}}," +
      "Customize,#{automatic-rename-format}}' ; " +
      'set-option -w automatic-rename on }',
  ],
  [
    TmuxOp.OpenSidebar({ side: 'left', splitFrom: pid('%1'), panel: null }),
    "split-window -t %1 '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-tree' \\; break-pane -d -n __sidebar-left \\; " +
      'set-option -w -t :__sidebar-left @tmuxy-window-type sidebar-left',
  ],
  [
    TmuxOp.OpenSidebar({ side: 'right', splitFrom: null, panel: null }),
    'split-window \\; break-pane -d -n __sidebar-right \\; ' +
      'set-option -w -t :__sidebar-right @tmuxy-window-type sidebar-right',
  ],

  [TmuxOp.NewSession({ name: 'tmuxy_17' }), 'new-session -d -s tmuxy_17'],
  [TmuxOp.KillSession({ name: null }), 'kill-session'],
  [TmuxOp.KillSession({ name: 'my work' }), "kill-session -t '=my work'"],
  [TmuxOp.SwitchClient({ session: 'my work' }), "switch-client -t '=my work'"],
  [TmuxOp.RenameSession({ session: 'work', name: 'play' }), "rename-session -t '=work' -- 'play'"],
  [TmuxOp.SourceConfig(), 'source-file $TMUXY_ENTRY_CONF'],
  [
    TmuxOp.ClearFocusRequest({ session: 'tmuxy' }),
    "set-option -u -t '=tmuxy:' @tmuxy-focus-request",
  ],
  [TmuxOp.AnnounceCellSize({ size: '8.5x17' }), 'set-option -g @tmuxy-cell-px 8.5x17'],

  [renameWindowPrompt(), 'command-prompt -I "#W" "rename-window -- \\"%%%\\""'],
  [renameSessionPrompt(), 'command-prompt -I "#S" "rename-session -- \\"%%%\\""'],
  // A quote or a backslash in a prompt's own words stays inside its word.
  [
    TmuxOp.CommandPrompt({ prompt: 'say "hi"', initial: 'a\\b "c"', template: null }),
    'command-prompt -p "say \\"hi\\"" -I "a\\\\b \\"c\\""',
  ],
  [TmuxOp.RawCommand({ command: 'choose-tree' }), 'choose-tree'],
];

describe('toTmuxCommand', () => {
  it.each(cases)('%o → %s', (op, command) => {
    expect(toTmuxCommand(op)).toBe(command);
  });

  it('types multi-line text line by line, so no line of it becomes a tmux command', () => {
    // Pane output a user selected and chose "Send keys" on.
    const text = "echo one\nrun-shell 'touch /tmp/pwned'\r\nlast";
    expect(toTmuxCommand(TmuxOp.SendText({ target: pid('%3'), text })).split('\n')).toEqual([
      "send-keys -t %3 -l -- 'echo one'",
      'send-keys -t %3 Enter',
      "send-keys -t %3 -l -- 'run-shell '\\''touch /tmp/pwned'\\'''",
      'send-keys -t %3 Enter',
      "send-keys -t %3 -l -- 'last'",
    ]);
  });

  it('splits a long line into chunks and keeps blank lines as Enter', () => {
    const text = `${'x'.repeat(1200)}\n\n`;
    expect(toTmuxCommand(TmuxOp.SendText({ target: pid('%1'), text })).split('\n')).toEqual([
      `send-keys -t %1 -l -- '${'x'.repeat(500)}'`,
      `send-keys -t %1 -l -- '${'x'.repeat(500)}'`,
      `send-keys -t %1 -l -- '${'x'.repeat(200)}'`,
      'send-keys -t %1 Enter',
      'send-keys -t %1 Enter',
    ]);
  });

  it('pastes multi-line text as ONE paste, so a bracketed-paste program inserts every line', () => {
    const text = 'line one\r\nline two\nline three';
    expect(toTmuxCommand(TmuxOp.PasteText({ target: pid('%3'), text })).split('\n')).toEqual([
      'set-buffer -b tmuxy-paste -- "line one\\012line two\\012line three"',
      PASTE_INTO_3,
    ]);
  });

  it('escapes what tmux or control mode would read as syntax, and keeps non-ASCII whole', () => {
    // A raw newline would end the command line; `;`, `$`, `~`, `#{`, quotes
    // and backslashes mean something inside a double-quoted tmux string.
    const text = 'echo $HOME; ls #{x}\n~ "q" \\ é';
    const [stage] = toTmuxCommand(TmuxOp.PasteText({ target: pid('%3'), text })).split('\n');
    expect(stage).toBe(
      'set-buffer -b tmuxy-paste -- ' +
        '"echo \\044HOME\\073 ls \\043\\173x\\175\\012\\176 \\042q\\042 \\134 \\303\\251"',
    );
  });

  it('strips every spelling of the end marker, so a clipboard cannot close the paste early', () => {
    const stage = (text: string) =>
      toTmuxCommand(TmuxOp.PasteText({ target: pid('%3'), text })).split('\n')[0];
    expect(stage('safe\x1b[201~rm -rf ~\x1b[200~')).toBe(
      'set-buffer -b tmuxy-paste -- "safe[201\\176rm -rf \\176[200\\176"',
    );
    // A parser that reads CSI parameters as numbers ends the
    // paste at `ESC [ 0201 ~` as well, and at the 8-bit C1 CSI (U+009B).
    expect(stage('echo safe\x1b[0201~; touch /tmp/pwned')).toBe(
      'set-buffer -b tmuxy-paste -- "echo safe[0201\\176\\073 touch /tmp/pwned"',
    );
    expect(stage('echo safe\x9b201~; touch /tmp/pwned')).toBe(
      'set-buffer -b tmuxy-paste -- "echo safe201\\176\\073 touch /tmp/pwned"',
    );
    // NUL, ESC, the rest of C0, DEL and all of C1 go; tab, newline and CR stay.
    expect(stage('a\x00b\x03c\x7fd\x80e\x9ff\tg\nh\ri')).toBe(
      'set-buffer -b tmuxy-paste -- "abcdef\\011g\\012h\\015i"',
    );
  });

  it('pastes into a session target alone: a name never reaches the shell the synced paste runs in', () => {
    expect(toTmuxCommand(TmuxOp.PasteText({ target: "x'; touch y; '", text: 'a' }))).toBe(
      `set-buffer -b tmuxy-paste -- "a"\npaste-buffer -p -d -b tmuxy-paste -t '=x'\\''; touch y; '\\'':'`,
    );
  });

  it('pastes an attachment path only into its target pane even with synchronized input', () => {
    const command = toTmuxCommand(
      TmuxOp.PasteText({ target: pid('%3'), text: '/tmp/screenshot.png', singlePane: true }),
    );
    expect(command).toBe(
      'set-buffer -b tmuxy-paste -- "/tmp/screenshot.png"\npaste-buffer -p -d -b tmuxy-paste -t %3',
    );
  });

  /**
   * A line for the preview reaches the pane only while tmux, in the same
   * command list, finds it previewing: a pane whose widget has ended is a
   * shell, and would run a page's `{"x":"$(…)"}` as a command.
   */
  it('types a preview line only inside one tmux check that the pane still previews', () => {
    const lines = toTmuxCommand(
      TmuxOp.SendPreviewLine({ paneId: pid('%7'), json: '{"emit":{"x":"$(rm -rf ~)"}}' }),
    ).split('\n');
    expect(lines).toEqual([
      'set-buffer -b tmuxy-preview-7 -- ' +
        '"\\173\\042emit\\042:\\173\\042x\\042:\\042\\044(rm -rf \\176)\\042\\175\\175\\012"',
      `if-shell -F -t %7 '${PANE_PREVIEWS}' ` +
        '{ paste-buffer -d -b tmuxy-preview-7 -t %7 } { delete-buffer -b tmuxy-preview-7 }',
    ]);
    // Nothing reaches the pane outside the check: no send-keys at all (an
    // Enter would reach every pane of a synchronized window), the newline
    // is the paste's own.
    expect(lines.filter((line) => /paste-buffer|send-keys/.test(line))).toHaveLength(1);
  });

  it('types a preview line as one line of printable ASCII, the same JSON value', () => {
    const json = JSON.stringify({ input: 'note', value: 'a\u2028b\u009bc\u007fé😀' });
    const [stage] = toTmuxCommand(TmuxOp.SendPreviewLine({ paneId: pid('%2'), json })).split('\n');
    const typed = stage
      .replace(/^set-buffer -b tmuxy-preview-2 -- "/, '')
      .replace(/"$/, '')
      .replace(/\\(\d{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
    expect(typed.endsWith('\n')).toBe(true);
    expect(/^[\x20-\x7e]*$/.test(typed.slice(0, -1))).toBe(true);
    expect(JSON.parse(typed)).toEqual(JSON.parse(json));
  });

  it('types a preview line into a pane id alone', () => {
    expect(toTmuxCommand(TmuxOp.SendPreviewLine({ paneId: 'main' as never, json: '{}' }))).toBe('');
  });

  it('stages a long paste in chunks, appending each after the first, every one after `--`', () => {
    // A chunk that starts with a dash is read by tmux as flags unless `--`
    // comes first ("unknown flag -1"), the first chunk or any later one.
    const text = '-1' + 'x'.repeat(498) + '-a -b' + 'x'.repeat(495) + 'x'.repeat(200);
    expect(toTmuxCommand(TmuxOp.PasteText({ target: pid('%3'), text })).split('\n')).toEqual([
      `set-buffer -b tmuxy-paste -- "-1${'x'.repeat(498)}"`,
      `set-buffer -a -b tmuxy-paste -- "-a -b${'x'.repeat(495)}"`,
      `set-buffer -a -b tmuxy-paste -- "${'x'.repeat(200)}"`,
      PASTE_INTO_3,
    ]);
  });
});

describe('quote', () => {
  it('single-quotes text, closing and reopening around a quote', () => {
    expect(quote('a b')).toBe("'a b'");
    expect(quote("it's")).toBe("'it'\\''s'");
  });

  it('keeps text with a newline on one command line', () => {
    // Control mode reads a command per line: a raw newline in a name would
    // run what follows it as a command of its own.
    const quoted = quote("x\nrun-shell 'id'\r");
    expect(quoted).not.toMatch(/[\n\r]/);
    expect(quoted).toBe('"x\\012run-shell \'id\'\\015"');
    expect(toTmuxCommand(TmuxOp.RenameWindow({ target: null, name: 'a\nkill-server' }))).toBe(
      'rename-window -- "a\\012kill-server"',
    );
  });
});

describe('AnswerOffer', () => {
  it('types an offered command as text, never as flags or extra commands', () => {
    const lines = toTmuxCommand(
      TmuxOp.AnswerOffer({ paneId: pid('%3'), command: '-t %4 x\nkill-server', run: true }),
    ).split('\n');
    expect(lines).toEqual([
      'set-option -pu -t %3 @tmuxy-ask',
      "send-keys -t %3 -l -- '-t %4 x'",
      'send-keys -t %3 Enter',
      "send-keys -t %3 -l -- 'kill-server'",
      'send-keys -t %3 Enter',
    ]);
  });
});

describe('pinPrefix', () => {
  it('pins the window, then the pane', () => {
    expect(pinPrefix(wid('@1'), pid('%2'))).toBe('select-window -t @1 \\; select-pane -t %2 \\; ');
    expect(pinPrefix(wid('@1'), null)).toBe('select-window -t @1 \\; ');
    expect(pinPrefix(null, pid('%2'))).toBe('select-pane -t %2 \\; ');
    expect(pinPrefix(null, null)).toBe('');
  });
});
