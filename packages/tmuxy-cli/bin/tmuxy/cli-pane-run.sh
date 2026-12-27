#!/usr/bin/env bash

# How often a waited-on pane is looked at. tmux emits no notification a
# browser-side client could relay, and a read-only `display-message` is cheap.
WAIT_POLL_INTERVAL=0.15

_wait_nap() { sleep "$WAIT_POLL_INTERVAL" 2>/dev/null || sleep 1; }

_duration_seconds() {
  local value="$1" n unit
  n="${value%[smh]}"
  case "$n" in
    '' | *[!0-9]*) _die_usage "not a duration: '$value' (use 30s, 10m, 2h)" ;;
  esac
  # Decimal, a leading 0 and all: bash reads `08` as octal.
  n=$((10#$n))
  unit="${value#"${value%[smh]}"}"
  case "$unit" in
    m) echo $((n * 60)) ;;
    h) echo $((n * 3600)) ;;
    *) echo "$n" ;;
  esac
}

_wait_done() {
  if [ "$JSON_OUT" = true ]; then
    if [ "$2" -eq 0 ]; then
      printf '{"ok":true,"paneId":%s,"status":0}\n' "$(json_string "$1")"
    else
      printf '{"ok":false,"error":%s,"code":%s,"paneId":%s,"status":%s}\n' \
        "$(json_string "command in $1 exited with status $2")" "$2" "$(json_string "$1")" "$2"
    fi
  fi
  exit "$2"
}

usage_pane_run() {
  cat <<'EOF'
Usage: tmuxy pane run [options] -- <command...>

Run a command in a new pane, split from this one, and print the pane's id.
With --wait, block until the command exits and exit with ITS status, so a
script can branch on it (`if tmuxy pane run --wait -- npm test; then …`).

Options:
  --wait            Wait for the command; exit with its status
  --for DURATION    With --wait: give up after 30s, 10m, 2h… (exit 1)
  --split right|below   Where the new pane goes (default: below)
  --ratio N         The new pane's share of the split, in percent
  --cwd DIR         Start the command in DIR
  --label L         Name the pane, for `-t L` on every other command
  --focus=false     Leave the focus where it is
  --keep-open       Keep the pane open after the command exits
  --json            {"ok":…,"paneId":"%N"} (with --wait: "status" too)
EOF
}

cmd_pane_run() {
  local wait=false keep_open=false split="-v" ratio="" cwd="" label="" focus="" for="" cmd=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h) usage_pane_run; return ;;
      --wait) wait=true; shift ;;
      --for) [ -n "${2:-}" ] || _die_usage "--for needs a duration"; for="$2"; shift 2 ;;
      --split)
        case "${2:-}" in
          right) split="-h" ;;
          below) split="-v" ;;
          *) _die_usage "--split takes right or below" ;;
        esac
        shift 2
        ;;
      --ratio)
        case "${2:-}" in
          '' | *[!0-9]*) _die_usage "--ratio takes a percentage" ;;
        esac
        ratio="$2"; shift 2
        ;;
      --cwd) [ -n "${2:-}" ] || _die_usage "--cwd needs a directory"; cwd="$2"; shift 2 ;;
      --label) [ -n "${2:-}" ] || _die_usage "--label needs a name"; label="$2"; shift 2 ;;
      --focus=false|--no-focus) focus=" -d"; shift ;;
      --focus=true|--focus) shift ;;
      --keep-open) keep_open=true; shift ;;
      --) shift; cmd=("$@"); break ;;
      -*) _die_usage "unknown option '$1'" usage_pane_run ;;
      *) cmd=("$@"); break ;;
    esac
  done
  [ ${#cmd[@]} -gt 0 ] || _die_usage "command required (after --)" usage_pane_run
  # A label is one field of `pane list`'s tab-separated rows (no control chars),
  # and must be resolvable by `_resolve_target` (which hands tmux ids, leading
  # digits, `:`, `.` and `{…}` straight to tmux as targets).
  case "$label" in
    *[[:cntrl:]]*) _die_usage "--label takes no control characters" usage_pane_run ;;
    %[0-9]* | @[0-9]* | \$[0-9]* | [0-9]* | *:* | *.* | '{'*)
      _die_usage "--label '$label' looks like a tmux target (cannot contain ':' or '.', or start with a digit, '%', '@', '\$' or '{')" usage_pane_run
      ;;
  esac
  local deadline=""
  if [ -n "$for" ]; then
    local seconds
    seconds="$(_duration_seconds "$for")" || exit $?
    deadline=$(($(date +%s) + seconds))
  fi

  # The command runs through a wrapper script, as a float's does: it keeps
  # the command out of the tmux command list, where its quoting would have to
  # survive both the shell and tmux's parser, and it is what records the exit
  # status — tmux's own `pane_dead_status` needs remain-on-exit set before
  # the program can exit, which a fast one does before any second command.
  local dir dir_q
  dir=$(mktemp -u "${TMPDIR:-/tmp}/tmuxy-run.XXXXXX")
  # Clean up on exit while this process owns the directory (before the pane
  # starts, and while `--wait` runs without `--keep-open`). Set before the
  # directory is made, so a Ctrl+C at any moment after that removes it.
  _PANE_RUN_DIR="$dir"
  trap '[ -z "${_PANE_RUN_DIR:-}" ] || rm -rf -- "$_PANE_RUN_DIR"' EXIT
  # `mkdir` refuses a name that is taken, which is then not ours to remove.
  mkdir -m 700 "$dir" || { _PANE_RUN_DIR=""; exit "$EXIT_FAILED"; }
  dir_q="$(printf '%q' "$dir")"
  {
    echo '#!/bin/bash'
    echo "dir=$dir_q"
    # Nobody waiting, or a pane kept open past `--wait`, means the wrapper
    # owns cleanup on normal exit, hangup (pane kill) or termination.
    if ! $wait || $keep_open; then
      # shellcheck disable=SC2016 # $dir expands inside the generated wrapper
      echo 'trap '\''rm -rf -- "$dir"'\'' EXIT'
      echo "trap 'exit 129' HUP"
      echo "trap 'exit 143' TERM"
    fi
    # Each word quoted for the shell again: `sh -c "echo a; sleep 1"` is one
    # word to the caller and has to reach sh as one.
    printf '%q ' ${cmd[@]+"${cmd[@]}"}
    echo
    echo 'status=$?'
    # Atomic publish so `--wait` never reads a newly created empty file.
    # shellcheck disable=SC2016 # $status and $dir expand inside the generated wrapper
    echo '{ printf '\''%s\n'\'' "$status" > "$dir/status.tmp" && mv -f "$dir/status.tmp" "$dir/status"; } 2>/dev/null || true'
    if $keep_open; then
      echo 'printf "\n[tmuxy: exited %s] press Enter to close\n" "$status"'
      echo 'read -r _'
    fi
    echo 'exit "$status"'
  } > "$dir/run.sh"

  # The label goes in the split's own command list: a fast command's pane
  # can be gone before a second command could name it. `splitw` without
  # `-d` makes the new pane current for the commands after it, so with a
  # label `selectp -l` gives the focus back in place of `-d`.
  local flags="$split" after=""
  if [ -n "$label" ]; then
    after=" \\; set-option -p $OPT_PANE_LABEL $(tmux_run_shell_arg "$label")"
    [ -z "$focus" ] || after="$after \\; selectp -l"
  else
    flags="$flags$focus"
  fi
  [ -z "$ratio" ] || flags="$flags -l $ratio%"
  if [ -n "$cwd" ]; then
    case "$cwd" in
      /*) ;;
      *) [ ! -d "$cwd" ] || cwd="$(CDPATH='' cd -- "$cwd" && pwd)" ;;
    esac
    flags="$flags -c $(tmux_run_shell_format_arg "$cwd")"
  else
    local cwd_flag=""
    cwd_flag="$(_pane_start_dir_flag "${TMUX_PANE:-}")" || exit $?
    flags="$flags$cwd_flag"
  fi
  local out pane_id
  out=$(_mutate "splitw$CALLER_T $flags -P -F '##{pane_id}' $(shquote "bash $dir/run.sh")$after") || exit $?
  pane_id=$(echo "$out" | grep -o '%[0-9]*' | tail -1 || true)
  [ -n "$pane_id" ] || _fail "$EXIT_FAILED" "tmux created no pane"
  if ! $wait || $keep_open; then
    _PANE_RUN_DIR=""
  fi

  if ! $wait; then
    if [ "$JSON_OUT" = true ]; then
      json_ok "paneId=$(json_string "$pane_id")"
    else
      echo "$pane_id"
    fi
    return 0
  fi

  [ "$JSON_OUT" = true ] || echo "$pane_id"
  local status rc
  while :; do
    if [ -f "$dir/status" ]; then
      status=$(cat "$dir/status")
      _wait_done "$pane_id" "${status:-1}"
    fi
    rc=0
    _pane_read "$pane_id" '#{pane_id}' >/dev/null 2>&1 || rc=$?
    _exit_if_no_server "$rc"
    if [ "$rc" -ne 0 ]; then
      rm -rf -- "$dir"
      _fail "$EXIT_FAILED" "$pane_id closed before the command reported its status"
    fi
    if [ -n "$deadline" ] && [ "$(date +%s)" -ge "$deadline" ]; then
      _fail "$EXIT_FAILED" "still running in $pane_id after $for"
    fi
    _wait_nap
  done
}

# The status a `pane run` wrapper wrote, from the pane's start command
# (`bash <dir>/run.sh`, quoted as tmux shows a word with a space); nothing
# until it has written one, and for any other pane.
_run_status() {
  local start="$1" dir status=""
  case "$start" in
    \'*\' | \"*\") start="${start:1:${#start}-2}" ;;
  esac
  case "$start" in
    "bash "*/run.sh) dir="${start#bash }" ;;
    *) return 0 ;;
  esac
  dir="${dir%/run.sh}"
  case "${dir##*/}" in
    tmuxy-run.*) ;;
    *) return 0 ;;
  esac
  [ ! -f "$dir/status" ] || status="$(cat "$dir/status" 2>/dev/null || true)"
  case "$status" in
    '' | *[!0-9]*) ;;
    *) printf '%s' "$status" ;;
  esac
}

cmd_pane_wait() {
  local target="" for=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h)
        cat <<'EOF'
Usage: tmuxy pane wait <target> [--for DURATION]

Wait for the program in a pane to exit, and exit with its status. The pane
is kept open (remain-on-exit) so the status can be read; `tmuxy pane kill`
closes it. --for gives up after 30s, 10m, 2h… with exit 1.
EOF
        return
        ;;
      --for) [ -n "${2:-}" ] || _die_usage "--for needs a duration"; for="$2"; shift 2 ;;
      -*) _die_usage "unknown option '$1'" ;;
      *) target="$1"; shift ;;
    esac
  done
  [ -n "$target" ] || _die_usage "target required (a pane id or label)"
  local deadline=""
  if [ -n "$for" ]; then
    local seconds
    seconds="$(_duration_seconds "$for")" || exit $?
    deadline=$(($(date +%s) + seconds))
  fi
  local pane_id rc=0
  pane_id="$(_resolve_target "$target")" || exit $?
  _pane_read "$pane_id" '#{pane_id}' >/dev/null 2>&1 || rc=$?
  _exit_if_no_server "$rc"
  [ "$rc" -eq 0 ] || _fail "$EXIT_TARGET" "no such pane: $target"
  # Kept open once the program exits, or its status would die with it.
  _mutate "set-option -p -t $(shquote "$pane_id") remain-on-exit on"

  local line dead status signal run_status
  while :; do
    line=$(_pane_read "$pane_id" $'#{pane_dead}\t#{pane_dead_status}\t#{pane_dead_signal}\t#{pane_start_command}' 2>/dev/null) \
      || _fail "$EXIT_FAILED" "$pane_id went away"
    dead="${line%%$'\t'*}"
    line="${line#*$'\t'}"
    status="${line%%$'\t'*}"
    line="${line#*$'\t'}"
    signal="${line%%$'\t'*}"
    # A `pane run --keep-open` pane outlives its program, waiting for Enter:
    # the status is the one its wrapper wrote beside itself.
    run_status="$(_run_status "${line#*$'\t'}")"
    [ -z "$run_status" ] || _wait_done "$pane_id" "$run_status"
    if [ "$dead" = 1 ]; then
      # tmux has no status for a program a signal ended, only the signal:
      # 128 plus its number, as a shell reports it. Neither is a failure.
      if [ -z "$status" ]; then
        case "$signal" in
          '' | *[!0-9]*) status=1 ;;
          *) status=$((128 + 10#$signal)) ;;
        esac
      fi
      _wait_done "$pane_id" "$status"
    fi
    if [ -n "$deadline" ] && [ "$(date +%s)" -ge "$deadline" ]; then
      _fail "$EXIT_FAILED" "still running in $pane_id after $for"
    fi
    _wait_nap
  done
}

cmd_pane_capture() {
  local target="" trim=false unwrap=false flags=(-p) format=text
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h)
        cat <<'EOF'
Usage: tmuxy pane capture [-t <target>|<target>] [--trim] [--unwrap] [--format text|vt|html] [--json]

What is on a pane's screen. --trim drops trailing spaces and blank lines;
--unwrap joins lines the pane wrapped; --format vt keeps the colours as
escape sequences, html renders them as spans.

A pane that shows a page (tmuxy open) answers the page's file as written, not
its screen; --json adds widget, file, kind and, for a page opened with --data,
dataFile and data. --format vt and html are refused (exit 2); --trim and
--unwrap do nothing. A page whose file cannot be read fails with exit 1.
EOF
        return
        ;;
      -t) [ -n "${2:-}" ] || _die_usage "-t needs a pane or label"; target="$2"; shift 2 ;;
      --trim) trim=true; shift ;;
      --unwrap) unwrap=true; flags+=(-J); shift ;;
      --format)
        case "${2:-}" in
          text|vt|html) format="$2" ;;
          *) _die_usage "--format takes text, vt or html" ;;
        esac
        shift 2
        ;;
      -*) _die_usage "unknown option '$1'" ;;
      *) target="$1"; shift ;;
    esac
  done
  [ "$format" = text ] || flags+=(-e)
  _pane_t "$target"
  [ -z "${PANE_ID:-}" ] || flags+=(-t "$PANE_ID")
  PANE_WIDGET=""
  if [ -n "${PANE_ID:-}" ]; then
    _pane_widget "$PANE_ID"
  fi
  if [ "${PANE_WIDGET:-}" = preview ]; then
    [ "$format" = text ] || _die_usage "--format $format means nothing for a page: its file is not a screen"
    find_server_cmd || exit 1
    local page_args=(page-capture --target "$PANE_ID")
    [ "$JSON_OUT" != true ] || page_args+=(--json)
    exec "${SERVER_CMD[@]}" "${page_args[@]}"
  fi
  local content
  content=$(_or_refused _tmux_read capture-pane ${flags[@]+"${flags[@]}"}) || exit $?
  if $trim; then
    content=$(printf '%s\n' "$content" | awk '{ sub(/[ \t]+$/, ""); line[NR] = $0; if ($0 != "") last = NR } END { for (i = 1; i <= last; i++) print line[i] }')
  elif $unwrap; then
    # tmux's `-J` joins wrapped lines and also preserves trailing spaces;
    # strip them so `--unwrap` matches default capture-pane while keeping
    # blank lines unless `--trim` is also passed.
    content=$(printf '%s\n' "$content" | awk '{ sub(/[ ]+$/, ""); print }')
  fi
  if [ "$format" = html ]; then
    find_server_cmd || exit 1
    content=$(printf '%s\n' "$content" | "${SERVER_CMD[@]}" capture-html) || exit $?
  fi
  if [ "$JSON_OUT" = true ]; then
    printf '{"content":%s,"format":"%s","paneId":%s}\n' "$(json_string "$content")" "$format" "$(json_string "$PANE_ID")"
  else
    printf '%s\n' "$content"
  fi
}

# A pane's widget tag, as PANE_WIDGET: what tells a page from a terminal.
_pane_widget() {
  local rc=0
  PANE_WIDGET="$(_pane_read "$1" "#{$OPT_PANE_WIDGET}" 2>/dev/null)" || rc=$?
  _exit_if_no_server "$rc"
  [ "$rc" -eq 0 ] || _fail "$EXIT_TARGET" "no such pane: $1"
}

# A pane's id, widget tag and server socket, as LISTEN_ID, LISTEN_WIDGET and
# LISTEN_SOCKET: what `pane listen` needs to find the widget's message log
# and to see it end. Split by hand: `read` would merge the two tabs around
# an empty tag, a tab being whitespace to it.
_listen_read() {
  local said rest
  said="$(_pane_read "$1" "#{pane_id}"$'\t'"#{$OPT_PANE_WIDGET}"$'\t''#{socket_path}' 2>/dev/null)" || return $?
  LISTEN_ID="${said%%$'\t'*}"
  rest="${said#*$'\t'}"
  LISTEN_WIDGET="${rest%%$'\t'*}"
  LISTEN_SOCKET="${rest#*$'\t'}"
}

# The inode of a file, or nothing: what tells a log that started over (a new
# file put in its place) from the one open on fd 5. `[ -ef /dev/fd/5 ]`
# would do it on Linux, but bash on macOS never finds the two the same. A
# file that is gone answers nothing and succeeds: under `set -e` and
# `pipefail` a failing `ls` would end the listener.
_listen_inode() {
  { ls -di -- "$1" 2>/dev/null || :; } | awk '{print $1}'
}

# Open the log on fd 5, and keep the inode of the file opened: taken on both
# sides of the open, until the two agree, so a log replaced in that moment is
# never mistaken for the one open. Fails when the log is gone: the preview
# ended, and removed it. Under `set -e` a bare `exec` that cannot open its
# file would end the listener with status 1 instead.
_listen_open() {
  local before
  while :; do
    before="$(_listen_inode "$1")"
    [ -n "$before" ] || return 1
    exec 5<"$1" 2>/dev/null || return 1
    LISTEN_INODE="$(_listen_inode "$1")"
    [ "$before" != "$LISTEN_INODE" ] || break
  done
}

# Print the lines of the log on fd 5 that are complete, the last one cut
# short by the end of the file kept in LISTEN_PARTIAL for the next pass.
_listen_print() {
  local line
  while IFS= read -r line <&5; do
    printf '%s\n' "$LISTEN_PARTIAL$line"
    LISTEN_PARTIAL=""
  done
  LISTEN_PARTIAL="$LISTEN_PARTIAL$line"
}

cmd_pane_listen() {
  local target="" from_start=false wait=10s
  while [ $# -gt 0 ]; do
    case "$1" in
      --help|-h)
        cat <<'EOF2'
Usage: tmuxy pane listen [target] [--from-start] [--wait DURATION] [--json]

Print the lines the preview in a pane (tmuxy open) receives, one JSON object
per line, as they arrive: {"emit":…} from a page's tmuxy.emit(), and
{"input":…} from a markdown form control. Exits 0 when the preview ends.

The target defaults to this pane. A listener started before its preview
waits for it (--wait, 10s by default; 0 does not wait) and then prints
every line the preview receives. One started while a preview shows prints
what arrives from then on; --from-start prints what came before first.

Exit codes: 3 no such pane, 1 the pane shows no preview.
EOF2
        return
        ;;
      --from-start) from_start=true; shift ;;
      --wait) [ -n "${2:-}" ] || _die_usage "--wait needs a duration"; wait="$2"; shift 2 ;;
      -*) _die_usage "unknown option '$1'" ;;
      *) [ -z "$target" ] || _die_usage "one target only"; target="$1"; shift ;;
    esac
  done
  local pane_id="${TMUXY_CALLER_PANE:-}"
  if [ -n "$target" ]; then
    pane_id="$(_resolve_target "$target")" || exit $?
  fi
  [ -n "$pane_id" ] || _die_usage "target required outside a pane (a pane id or label)"
  local seconds deadline
  seconds="$(_duration_seconds "$wait")" || exit $?
  deadline=$(($(date +%s) + seconds))

  # The preview, or a short wait for one: a plugin starts its listener in
  # the pane, then the preview there.
  local rc=0 waited=false
  _listen_read "$pane_id" || rc=$?
  _exit_if_no_server "$rc"
  [ "$rc" -eq 0 ] || _fail "$EXIT_TARGET" "no such pane: ${target:-$pane_id}"
  local id="$LISTEN_ID" log
  log="$(preview_message_log "$LISTEN_SOCKET" "$id")"
  # The widget makes its log before it tags the pane, so once the tag says
  # preview the log there is this preview's.
  while [ "$LISTEN_WIDGET" != preview ] || [ ! -f "$log" ]; do
    [ "$(date +%s)" -lt "$deadline" ] || _fail "$EXIT_FAILED" "$id shows no preview"
    waited=true
    _wait_nap
    rc=0
    _listen_read "$id" || rc=$?
    _exit_if_no_server "$rc"
    [ "$rc" -eq 0 ] || _fail "$EXIT_TARGET" "no such pane: $id"
  done

  # A preview that ended in that moment took its log, and said nothing.
  _listen_open "$log" || return 0
  LISTEN_PARTIAL=""
  # Joining a preview that is under way: from what arrives next, unless
  # asked for all of it. A listener that waited for the preview missed
  # nothing by starting at the top. A line still being written is the next.
  if ! $from_start && ! $waited; then
    local skipped=""
    while IFS= read -r skipped <&5; do :; done
    LISTEN_PARTIAL="$skipped"
  fi
  # Until the preview ends: the log read every nap, the tag about once a
  # second, or at once when the log is gone. A log that is another file now
  # has started over: the old one is read to its end, the new from its top.
  # The log is looked at once a pass: gone between two looks, it would read
  # as replaced, and the preview that took it has ended.
  local naps=0 now
  while :; do
    _listen_print
    now="$(_listen_inode "$log")"
    if [ -n "$now" ] && [ "$now" != "$LISTEN_INODE" ]; then
      _listen_print
      [ -z "$LISTEN_PARTIAL" ] || printf '%s\n' "$LISTEN_PARTIAL"
      LISTEN_PARTIAL=""
      _listen_open "$log" || break
      continue
    fi
    if [ -z "$now" ] || [ $((naps % 7)) -eq 6 ]; then
      _listen_read "$id" || break
      [ "$LISTEN_WIDGET" = preview ] || break
    fi
    naps=$((naps + 1))
    _wait_nap
  done
  # What it wrote before the tag went.
  _listen_print
  [ -z "$LISTEN_PARTIAL" ] || printf '%s\n' "$LISTEN_PARTIAL"
  exec 5<&-
}
