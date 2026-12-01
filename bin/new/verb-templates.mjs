/**
 * The text `verb.mjs` writes: the shell helpers every scaffolded verb shares,
 * the verb's dispatch case, and its CLI test.
 */

/** Appended to `_contract` the first time a scaffold needs each function. */
export const ARGS_HELPER = `
# The arguments of a verb that takes one value, \`[-t <target>] [--] <value>\`:
# sets VERB_TARGET and VERB_VALUE. A word starting with a dash is the value
# only after \`--\`. The value is written as a tmux argument: one ending in
# \`;\` would end the command there, so it goes as \`\\;\`. Returns 1 for --help.
# shellcheck disable=SC2034 # both are read by the verb that called this
_verb_args() {
  VERB_TARGET=""
  VERB_VALUE=""
  local options=true given=false
  while [ $# -gt 0 ]; do
    if [ "$options" = true ]; then
      case "$1" in
        --help | -h) return 1 ;;
        -t)
          [ -n "\${2:-}" ] || _die_usage "-t needs a target"
          VERB_TARGET="$2"
          shift 2
          continue
          ;;
        --)
          options=false
          shift
          continue
          ;;
        -*) _die_usage "invalid argument '$1'" ;;
      esac
    fi
    [ "$given" = false ] || _die_usage "one value (quote it): '$1' is a second"
    VERB_VALUE="$1"
    given=true
    shift
  done
  [ "$given" = true ] || _die_usage "value required"
  case "$VERB_VALUE" in *\\;) VERB_VALUE="\${VERB_VALUE%;}\\;" ;; esac
}
`;

const LIVE_PANE = `
# \`_pane_t\`, for a pane that has to still be there: exit 3 for a closed one.
_live_pane_t() {
  _pane_t "\${1:-}"
  [ -n "\${1:-}" ] || return 0
  local rc=0
  _pane_read "$PANE_ID" '#{pane_id}' >/dev/null 2>&1 || rc=$?
  _exit_if_no_server "$rc"
  [ "$rc" -eq 0 ] || _fail "$EXIT_TARGET" "no such pane: $PANE_ID"
}
`;

const LIVE_TAB = `
# \`_tab_t\`, for a tab that has to still be there: exit 3 for a closed one,
# which tmux's display-message answers for another window, or for none.
_live_tab_t() {
  _tab_t "\${1:-}"
  [ -n "$TAB_ID" ] || return 0
  local rc=0 said
  said="$(_tmux_read display-message -p -t "$TAB_ID" '#{window_id}' 2>/dev/null)" || rc=$?
  _exit_if_no_server "$rc"
  case "$TAB_ID" in
    @*) [ "$said" = "$TAB_ID" ] ;;
    *) [ -n "$said" ] ;;
  esac || _fail "$EXIT_TARGET" "no such tab: $TAB_ID"
}
`;

/** What differs between the nouns a verb can be scaffolded under. */
export const NOUNS = {
  pane: {
    script: 'packages/tmuxy-cli/bin/tmuxy/cli-pane.sh',
    doc: 'docs/FEATURES.md',
    prefix: 'P',
    live: LIVE_PANE,
    scope: '-p$PANE_T',
    id: ['paneId', '$PANE_ID'],
    gone: { target: '%7', env: "MOCK_TMUX_GONE_PANES: '%7'" },
    there: { target: '%7', env: "TMUX_PANE: '%1'" },
  },
  tab: {
    script: 'packages/tmuxy-cli/bin/tmuxy/cli-commands.sh',
    doc: 'docs/FEATURES-TABS.md',
    prefix: 'T',
    live: LIVE_TAB,
    scope: '-w$TAB_T',
    id: ['tabId', '$TAB_ID'],
    gone: { target: '@7', env: "MOCK_TMUX_WINDOW_ID: '@1'" },
    there: { target: '@7', env: "MOCK_TMUX_WINDOW_ID: '@7'" },
  },
};

export function dispatchCase(noun, verb) {
  const { scope, id } = NOUNS[noun];
  return `    ${verb})
      _verb_args "$@" || {
        echo "Usage: tmuxy ${noun} ${verb} [-t <target>] [--json] [--] <value>"
        return
      }
      _live_${noun}_t "$VERB_TARGET"
      # Keeps the value in a user option: replace this with the tmux command
      # the verb runs.
      _run_safe "set-option ${scope} @scaffold-${verb} $(operand "$VERB_VALUE")"
      _done "${id[0]}=$(json_string "${id[1]}")"
      ;;

`;
}

export function cliTest(noun, verb) {
  const { id, gone, there } = NOUNS[noun];
  return `const { runCLI } = require('./helpers/run-cli');

const commands = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);
const run = (args, env = {}) => runCLI(['${noun}', '${verb}', ...args], { env });

describe('tmuxy ${noun} ${verb}', () => {
  test('--help answers without reaching tmux', () => {
    const { stdout, exitCode, tmuxCalls } = run(['--help']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('Usage: tmuxy ${noun} ${verb}');
    expect(tmuxCalls).toEqual([]);
  });

  test('acts on the target, and --json names it', () => {
    const env = { ${there.env} };
    const { stdout, exitCode, tmuxCalls } = run(['--json', '-t', '${there.target}', 'text'], env);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ ok: true, ${id[0]}: '${there.target}' });
    expect(commands(tmuxCalls)).toHaveLength(1);
    expect(commands(tmuxCalls)[0]).toContain("-t '${there.target}'");
  });

  test('a value starting with a dash is refused as a flag, and taken after --', () => {
    const flag = run(['-x']);
    expect(flag.exitCode).toBe(2);
    expect(commands(flag.tmuxCalls)).toEqual([]);

    const value = run(['--', '-x']);
    expect(value.exitCode).toBe(0);
    expect(commands(value.tmuxCalls)[0]).toContain("-- '-x'");
  });

  test('a value ending in ; stays one argument of one command', () => {
    const { exitCode, tmuxCalls } = run(['end;']);
    expect(exitCode).toBe(0);
    expect(commands(tmuxCalls)[0]).toContain("-- 'end\\\\;'");
  });

  test('a closed target is exit 3, and nothing runs', () => {
    const env = { ${gone.env} };
    const { exitCode, tmuxCalls } = run(['-t', '${gone.target}', 'text'], env);
    expect(exitCode).toBe(3);
    expect(commands(tmuxCalls)).toEqual([]);
  });
});
`;
}
