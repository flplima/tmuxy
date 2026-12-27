#!/usr/bin/env bash

# A tab to act on: an `@id`, an index or a `session:window` target is handed
# back as written; anything else is a tab NAME, which must name exactly one
# window (exit 3 otherwise, with nothing changed).
_resolve_tab() {
  local target="$1" rows matches count rc=0
  case "$target" in
    @[0-9]* | [0-9]* | \$[0-9]* | %[0-9]* | *:* | '{'*) printf '%s' "$target"; return 0 ;;
  esac
  rows="$(_tmux_read list-windows -a -F $'#{window_id}\t#{window_name}\t#{session_name}' 2>/dev/null)" || rc=$?
  _exit_if_no_server "$rc"
  # The name reaches awk through the environment: `-v` would read the
  # escapes in it, and `a\b` would name no tab.
  matches="$(printf '%s\n' "$rows" | want="$target" awk -F'\t' '$2 == ENVIRON["want"] { print $1 "\t" $3 }')"
  [ -n "$matches" ] || _fail "$EXIT_TARGET" "no tab named '$target'"
  count="$(printf '%s\n' "$matches" | wc -l | tr -d ' ')"
  if [ "$count" -ne 1 ]; then
    if [ "$JSON_OUT" != true ]; then
      echo "Error: '$target' names $count tabs; nothing changed. Pass the tab id:" >&2
      printf '%s\n' "$matches" | awk -F'\t' '{ printf "  %s  (session %s)\n", $1, $2 }' >&2
      exit "$EXIT_TARGET"
    fi
    _fail "$EXIT_TARGET" "'$target' names $count tabs; nothing changed"
  fi
  printf '%s' "${matches%%$'\t'*}"
}

_tab_t() {
  TAB_ID=""
  TAB_T="$CALLER_T"
  [ -n "${1:-}" ] || return 0
  TAB_ID="$(_resolve_tab "$1")" || exit $?
  TAB_T=" -t $(shquote "$TAB_ID")"
}

# Resolve TAB_ID to its `@N` window id for `--json` output when it is empty
# (the caller's current tab) or a non-id target such as a window index (`2`).
_tab_id_for_json() {
  [ "$JSON_OUT" = true ] || return 0
  case "$TAB_ID" in
    @[0-9]*) return 0 ;;
  esac
  local target="${TAB_ID:-${TMUX_PANE:-}}" target_args=() resolved="" rc=0
  [ -z "$target" ] || target_args=(-t "$target")
  resolved="$(_tmux_read display-message -p ${target_args[@]+"${target_args[@]}"} '#{window_id}' 2>/dev/null)" || rc=$?
  _exit_if_no_server "$rc"
  case "$resolved" in
    @[0-9]*) TAB_ID="$resolved" ;;
  esac
}

# --- Tab subcommands ---

cmd_tab() {
  local sub="${1:-}"
  shift 2>/dev/null || true

  case "$sub" in
    list)
      for arg in "$@"; do
        case "$arg" in
          --help|-h) echo "Usage: tmuxy tab list [--json]"; return ;;
          *) _die_usage "invalid argument '$arg'" ;;
        esac
      done
      if [ "$JSON_OUT" = true ]; then
        # Floats, sidebars and hidden windows are no tabs; an untagged window
        # is a tab, as in a plain (non-tmuxy) session.
        local rows
        rows=$(_tmux_read list-windows -F "$LIST_WINDOWS_JSON_FMT") || exit $?
        printf '%s\n' "$rows" | \
          awk -F'\t' -v float="$WINDOW_TYPE_FLOAT" -v left="$WINDOW_TYPE_SIDEBAR_LEFT" -v right="$WINDOW_TYPE_SIDEBAR_RIGHT" -v hidden="$WINDOW_TYPE_HIDDEN" "$JSON_AWK"'BEGIN{printf "["; n=0} NF>0 && $6!=float && $6!=left && $6!=right && $6!=hidden{ if(n++) printf ","; printf "{\"id\":\"%s\",\"index\":%s,\"name\":\"%s\",\"panes\":%s,\"active\":%s}", jstr($1), $2, jstr($3), $4, ($5=="1"?"true":"false")} END{printf "]\n"}'
      else
        _tmux_read list-windows
      fi
      ;;

    create)
      # After `--` a word is the name, a leading dash and all.
      local name="" named=false
      for arg in "$@"; do
        if [ "$named" = true ]; then
          [ -n "$name" ] || name="$arg"
          continue
        fi
        case "$arg" in
          --help|-h) echo "Usage: tmuxy tab create [--json] [--] [name]"; return ;;
          --) named=true ;;
          -*) _die_usage "invalid argument '$arg'" ;;
          *) [ -z "$name" ] && name="$arg" ;;
        esac
      done
      # The tab itself is the server binary's `new-tab` (tmuxy-core
      # `tmux_command::NewTab`).
      find_server_cmd || exit "$EXIT_FAILED"
      # shellcheck disable=SC2154 # server_json is set by tmuxy-cli, which sources this file
      exec "${SERVER_CMD[@]}" new-tab ${server_json[@]+"${server_json[@]}"} -- ${name:+"$name"}
      ;;

    kill)
      local target="" force=false arg
      for arg in "$@"; do
        case "$arg" in
          --help|-h)
            echo "Usage: tmuxy tab kill [target] [--force]"
            echo "Refuses a tab with a pane that says it is working or waiting for an"
            echo "answer ($OPT_PANE_STATE), as the app asks first, or that a plugin's"
            echo "tab.close guard objects to; --force closes it anyway."
            return ;;
          --force) force=true ;;
          -*) _die_usage "unknown option '$arg'" ;;
          *) [ -z "$target" ] || _die_usage "one tab only: '$target' and '$arg'"; target="$arg" ;;
        esac
      done
      _tab_t "$target"
      _tab_id_for_json
      _guard_close "$TAB_ID" "" "$force"
      _record_window_reap_pids "${TAB_ID:-${TMUX_PANE:-}}"
      # The killed tab's parked group members are left in the stash, so the
      # sweep goes in the same command list: a `tab kill` of the caller's own
      # tab ends this shell with it, and a second command would never run.
      _mutate "killw$TAB_T \\; run-shell $(shquote "bash $SCRIPTS_DIR/pane-group gc")"
      _done "tabId=$(json_string "$TAB_ID")"
      ;;

    select)
      case "${1:-}" in
        --help|-h) echo "Usage: tmuxy tab select <index|@id|name>"; return ;;
        "") _die_usage "tab index, @id or name required" ;;
      esac
      [ $# -eq 1 ] || _die_usage "one tab only: '$1' and '$2'"
      _tab_t "$1"
      _mutate "select-window$TAB_T"
      _tab_id_for_json
      _done "tabId=$(json_string "$TAB_ID")"
      ;;

    next|prev)
      case "${1:-}" in
        --help|-h) echo "Usage: tmuxy tab $sub"; return ;;
      esac
      if [ "$sub" = next ]; then
        _mutate "next-window$CALLER_T"
      else
        _mutate "previous-window$CALLER_T"
      fi
      _done
      ;;

    rename)
      case "${1:-}" in
        --help|-h) echo "Usage: tmuxy tab rename [--] <name>"; return ;;
        --) shift ;;
      esac
      [ -n "${1:-}" ] || _die_usage "name required"
      [ $# -eq 1 ] || _die_usage "one name only (quote a name with spaces)"
      _mutate "rename-window$CALLER_T $(operand_format "$1")"
      _done "name=$(json_string "$1")"
      ;;

    layout)
      case "${1:-}" in
        --help|-h) cat <<'EOF'
Usage: tmuxy tab layout [next|even-h|even-v|main-h|main-v|tiled]
       tmuxy tab layout <plugin>.<layout>
       tmuxy tab layout off

The first form arranges the panes once. A plugin's layout keeps arranging
them as the focus moves and panes come and go, until `off`. `tmuxy plugin
list` shows the layouts there are.
EOF
          return ;;
      esac
      local layout="${1:-next}"
      case "$layout" in
        next) _mutate "next-layout$CALLER_T" ;;
        even-horizontal|even-vertical|main-horizontal|main-vertical|tiled|even-h|even-v|main-h|main-v)
          _mutate "select-layout$CALLER_T $(operand "$layout")" ;;
        off) _mutate "set-option -u -w$CALLER_T $OPT_LAYOUT" ;;
        *[!a-z0-9.-]* | .* | *. | *.*.*)
          _die_usage "invalid layout '$layout'. Use next, even-h, even-v, main-h, main-v, tiled, <plugin>.<layout> or off" ;;
        *.*) _mutate "set-option -w$CALLER_T $OPT_LAYOUT $(tmux_run_shell_arg "$layout")" ;;
        *) _die_usage "invalid layout '$layout'. Use next, even-h, even-v, main-h, main-v, tiled, <plugin>.<layout> or off" ;;
      esac
      _done "layout=$(json_string "$layout")"
      ;;

    --help|-h|"")
      usage_tab
      ;;

    *)
      _die_usage "Unknown tab command: $sub" usage_tab
      ;;
  esac
}

# --- Widget subcommands ---

cmd_widget() {
  local sub="${1:-}"
  shift 2>/dev/null || true

  case "$sub" in
    tree)
      case "${1:-}" in
        --help|-h) echo "Usage: tmuxy widget tree"; return ;;
      esac
      exec "$SCRIPTS_DIR/tmuxy-widget-tree"
      ;;

    preview)
      JSON_OUT="$JSON_OUT" PREVIEW_PROG="${PREVIEW_PROG:-tmuxy widget preview}" exec "$SCRIPTS_DIR/tmuxy-widget-preview" "$@"
      ;;

    --help|-h)
      usage_widget
      ;;

    "")
      usage_widget
      ;;

    *)
      _die_usage "Unknown widget command: $sub" usage_widget
      ;;
  esac
}

# --- Session subcommands ---

# --- Session verbs: new, rename, kill ---

# Is a session named exactly `$1` on the server? Exact, never a prefix: tmux's
# own `-t name` matches prefixes.
_session_exists() {
  local names rc=0
  names=$(_tmux_read list-sessions -F '#{session_name}' 2>/dev/null) || rc=$?
  _exit_if_no_server "$rc"
  case $'\n'"$names"$'\n' in *$'\n'"$1"$'\n'*) return 0 ;; esac
  return 1
}

# A name tmux keeps as written: it turns `:` and `.` into `_`, and a leading
# `-` would read as an option.
_check_session_name() {
  case "$1" in
    "") _die_usage "the session needs a name" ;;
    -*) _die_usage "a session name cannot start with '-'" ;;
    *[:.]*) _die_usage "a session name cannot hold ':' or '.'" ;;
    *[[:cntrl:]]*) _die_usage "a session name takes no control characters" ;;
  esac
  [ "$1" != "$STASH_SESSION" ] || _die_usage "'$1' is tmuxy's own"
}

# The answer of a session verb: the name, or `{"ok":true,"session":…}`.
_session_answer() {
  if [ "$JSON_OUT" = true ]; then
    json_ok "session=$(json_string "$1")"
  else
    echo "$1"
  fi
}

usage_session_new() {
  cat <<'EOF'
Usage: tmuxy session new [name] [--cwd DIR] [--json] [-- command...]

Create a session, detached: your own client stays where it is. With no name
it gets a memorable one (`quiet-meadow`). A name a session already has exits
1 and creates nothing. Prints the session's name.

Options:
  --cwd DIR    Start the first pane in DIR (exit 2 when it is no directory)
  --json       {"ok":true,"session":"<name>"}
  -- command   Run this in the first pane instead of the shell
EOF
}

cmd_session_new() {
  local name="" cwd="" cmd=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h) usage_session_new; return ;;
      --cwd) [ -n "${2:-}" ] || _die_usage "--cwd needs a directory"; cwd="$2"; shift 2 ;;
      --) shift; cmd=("$@"); break ;;
      -*) _die_usage "unknown option '$1'" usage_session_new ;;
      *)
        [ -z "$name" ] || _die_usage "one name only: '$name' and '$1'" usage_session_new
        name="$1"; shift
        ;;
    esac
  done
  if [ -n "$cwd" ] && [ ! -d "$cwd" ]; then
    _die_usage "--cwd: no such directory: $cwd"
  fi
  # Absolute: tmux keeps a relative -c as the session's path, and a pane
  # made later with no -c of its own would start in $HOME.
  [ -z "$cwd" ] || cwd="$(CDPATH='' cd -- "$cwd" && pwd)"
  if [ -z "$name" ]; then
    name="$(memorable_session_name)"
  else
    _check_session_name "$name"
    ! _session_exists "$name" || _fail "$EXIT_FAILED" "a session named '$name' exists; nothing created"
  fi

  local flags word shell_cmd=""
  flags="-d -s $(tmux_run_shell_format_arg "$name")"
  [ -z "$cwd" ] || flags="$flags -c $(tmux_run_shell_format_arg "$cwd")"
  if [ ${#cmd[@]} -gt 0 ]; then
    # Quote each word for the pane's shell without doubling `#`; the outer
    # `shquote` doubles `#` once for `run-shell`'s single format expansion.
    local sq="'" sq_esc="'\\''"
    for word in ${cmd[@]+"${cmd[@]}"}; do
      shell_cmd="$shell_cmd '${word//$sq/$sq_esc}'"
    done
    flags="$flags $(shquote "${shell_cmd# }")"
  fi
  _run_safe "new-session $flags" || _fail "$EXIT_FAILED" "tmux created no session"
  _session_answer "$name"
}

usage_session_rename() {
  cat <<'EOF'
Usage: tmuxy session rename [session] <new-name> [--json]

Rename a session; with one argument, the one you are in. A name another
session has exits 1. --json answers {"ok":true,"session":"<new-name>"}. The
session's snapshot, if any, keeps the old name until the session is saved
again.
EOF
}

cmd_session_rename() {
  local args=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h) usage_session_rename; return ;;
      -*) _die_usage "unknown option '$1'" usage_session_rename ;;
      *) args+=("$1"); shift ;;
    esac
  done
  local old="" new=""
  case ${#args[@]} in
    1) new="${args[0]}" ;;
    2) old="${args[0]}"; new="${args[1]}" ;;
    *) _die_usage "a new name is required" usage_session_rename ;;
  esac
  _check_session_name "$new"
  if [ -z "$old" ]; then
    local rc=0 target_args=()
    [ -z "${TMUX_PANE:-}" ] || target_args=(-t "$TMUX_PANE")
    old="$(_tmux_read display-message -p ${target_args[@]+"${target_args[@]}"} '#{session_name}')" || rc=$?
    _exit_if_no_server "$rc"
    [ -n "$old" ] || _fail "$EXIT_FAILED" "run this inside a tmuxy pane, or name the session"
  else
    _session_exists "$old" || _fail "$EXIT_TARGET" "no session named '$old'"
  fi
  [ "$old" != "$new" ] || _fail "$EXIT_FAILED" "the session is already named '$new'"
  ! _session_exists "$new" || _fail "$EXIT_FAILED" "a session named '$new' exists; nothing renamed"
  _run_safe "rename-session -t $(tmux_run_shell_arg "=$old") $(operand_format "$new")" \
    || _fail "$EXIT_FAILED" "tmux did not rename '$old'"
  _session_answer "$new"
}

usage_session_kill() {
  cat <<'EOF'
Usage: tmuxy session kill <session> [--json]

Kill a session and every pane in it. The session is always named: there is
no default, so a script cannot kill the one it runs in by leaving the name
out. A session that does not exist exits 3. --json answers
{"ok":true,"session":"<name>"}.

The session's snapshot stays, marked exited, so `tmuxy session restore`
brings it back; `tmuxy session forget <name>` deletes it.
EOF
}

cmd_session_kill() {
  local name=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h) usage_session_kill; return ;;
      -*) _die_usage "unknown option '$1'" usage_session_kill ;;
      *)
        [ -z "$name" ] || _die_usage "one session only" usage_session_kill
        name="$1"; shift
        ;;
    esac
  done
  [ -n "$name" ] || _die_usage "a session name is required" usage_session_kill
  [ "$name" != "$STASH_SESSION" ] || _die_usage "'$name' is tmuxy's own"
  _session_exists "$name" || _fail "$EXIT_TARGET" "no session named '$name'"
  _record_session_reap_pids "$name"
  # The killed session's parked group members stay in the stash, so the sweep
  # goes in the same command list: killing the caller's own session ends this
  # shell with it, and a second command would never run.
  _run_safe "kill-session -t $(tmux_run_shell_arg "=$name") \\; run-shell $(shquote "bash $SCRIPTS_DIR/pane-group gc")" \
    || _fail "$EXIT_FAILED" "tmux did not kill '$name'"
  _session_answer "$name"
}

cmd_session() {
  local sub="${1:-}"
  shift 2>/dev/null || true

  case "$sub" in
    switch)
      case "${1:-}" in
        --help|-h) exec bash "$SCRIPTS_DIR/session-switch" --help ;;
      esac
      exec bash "$SCRIPTS_DIR/session-switch" "$@"
      ;;

    connect)
      session_connect "$@"
      ;;

    new)
      cmd_session_new "$@"
      ;;
    rename)
      cmd_session_rename "$@"
      ;;
    kill)
      cmd_session_kill "$@"
      ;;

    save|snapshots)
      # Reads only (tmux queries and `ps`), safe as a plain subprocess.
      find_server_cmd || exit "$EXIT_FAILED"
      # shellcheck disable=SC2154 # server_json is set by tmuxy-cli, which sources this file
      exec "${SERVER_CMD[@]}" session "$sub" ${server_json[@]+"${server_json[@]}"} "$@"
      ;;

    restore)
      # A restore creates and splits, which must not run as bare tmux
      # subprocesses while a control-mode client is attached (docs/TMUX.md).
      # Inside `run-shell` the binary's own tmux calls are tmux-internal, the
      # same way every mutating helper in bin/tmuxy runs.
      case "${1:-}" in
        --help|-h) find_server_cmd; exec "${SERVER_CMD[@]}" session restore --help ;;
      esac
      # `--run` starts every pane's saved command without offering it first.
      # A person at a terminal can say so; a script or an agent, with no
      # terminal, gets the restore with each command offered instead.
      local quoted="" arg stdin_tty="" tty_redir=""
      for arg in "$@"; do
        if [ "$arg" = "--run" ]; then
          if ! [ -t 0 ]; then
            _fail "$EXIT_USAGE" "--run needs a terminal; without it each command is offered in its pane"
          fi
          stdin_tty="$(tty 2>/dev/null || true)"
        fi
        quoted="$quoted $(shquote "$arg")"
      done
      [ -z "$stdin_tty" ] || [ ! -c "$stdin_tty" ] || tty_redir=" < $(shquote "$stdin_tty")"
      find_server_cmd
      _run_shell "$(shquote "${SERVER_CMD[@]}") session restore$(_json_flag)$quoted$tty_redir"
      ;;

    forget)
      # `--force` kills a running session first: a kill is a mutation, so it
      # goes through run-shell; the file removal needs nothing from tmux.
      case "${1:-}" in
        --help|-h) find_server_cmd; exec "${SERVER_CMD[@]}" session forget --help ;;
      esac
      local quoted=""
      for arg in "$@"; do quoted="$quoted $(shquote "$arg")"; done
      find_server_cmd
      _run_shell "$(shquote "${SERVER_CMD[@]}") session forget$(_json_flag)$quoted"
      ;;

    --help|-h)
      usage_session
      ;;

    "")
      usage_session
      ;;

    *)
      _die_usage "Unknown session command: $sub" usage_session
      ;;
  esac
}

# --- Nav subcommand ---

cmd_nav() {
  local dir="${1:-}"

  case "$dir" in
    # The calling pane is $TMUX_PANE. run-shell's own `#{pane_id}` expands to
    # the session's current pane, which is a different pane when this runs
    # from inside a sidebar column — the nav script needs to know it is there.
    # (Resolved in two steps: `${TMUX_PANE:-#{pane_id}}` would let bash close
    # the expansion at the `}` inside the tmux format.)
    left|right|up|down|next|prev)
      local pane_arg="${TMUX_PANE:-}"
      [ -n "$pane_arg" ] || pane_arg='#{pane_id}'
      _run_shell "bash '$SCRIPTS_DIR/nav' $dir $pane_arg"
      _done "direction=$(json_string "$dir")"
      ;;
    --help|-h|"")
      usage_nav
      ;;
    *)
      _die_usage "Unknown direction: $dir" usage_nav
      ;;
  esac
}

# --- Run escape hatch ---

# What runs, what is refused and the help are the server binary's `run`
# (tmuxy-core `command_router::route_cli_run`).
cmd_run() {
  case "${1:-}" in
    --help|-h) ;;
    --) shift ;;
    -*) _die_usage "unknown option '$1'" ;;
  esac
  find_server_cmd || exit "$EXIT_FAILED"
  # shellcheck disable=SC2154 # server_json is set by tmuxy-cli, which sources this file
  exec "${SERVER_CMD[@]}" run ${server_json[@]+"${server_json[@]}"} -- "$@"
}

# --- Connect to a different tmux server (desktop app) ---

# The stages, the checks and the request are the server binary's
# `session-connect` and `connect` (tmuxy-verbs `connect_cli`).
session_connect() {
  find_server_cmd || exit "$EXIT_FAILED"
  # shellcheck disable=SC2154 # server_json is set by tmuxy-cli, which sources this file
  exec "${SERVER_CMD[@]}" session-connect ${server_json[@]+"${server_json[@]}"} "$@"
}

cmd_connect() {
  case "${1:-}" in
    --help|-h) usage_connect; return ;;
    "") session_connect ;;
  esac
  find_server_cmd || exit "$EXIT_FAILED"
  local session_args=()
  [ -z "${2:-}" ] || session_args=(--session "$2")
  # shellcheck disable=SC2154 # server_json is set by tmuxy-cli, which sources this file
  exec "${SERVER_CMD[@]}" connect ${server_json[@]+"${server_json[@]}"} --socket "$1" ${session_args[@]+"${session_args[@]}"}
}
