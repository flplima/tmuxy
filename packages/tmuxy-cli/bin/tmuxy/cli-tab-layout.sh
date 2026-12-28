#!/bin/bash
# `tmuxy tab layout` and `tmuxy tab state`: how a tab is arranged, and what
# plugins keep on it. Sourced by tmuxy-cli, after cli-commands.sh.

# Take `-t <tab>` out of a tab verb's words: TAB_ARGS is the rest, and TAB_T
# the target.
_tab_flag() {
  local target=""
  TAB_ARGS=()
  while [ $# -gt 0 ]; do
    case "$1" in
      -t) [ -n "${2:-}" ] || _die_usage "-t needs a tab"; target="$2"; shift 2 ;;
      *) TAB_ARGS+=("$1"); shift ;;
    esac
  done
  _tab_t "$target"
}

# `tmuxy tab state` past its target. A write replaces the key's own word inside
# tmux (`set-option -F` over the option's value), so two plugins writing at once
# both land.
_tab_state() {
  local name="${1:-}" value="${2:-}" target="${TAB_ID:-${TMUX_PANE:-}}" words
  local target_args=()
  [ $# -le 2 ] || _die_usage "one key and one value at most"
  if [ $# -gt 0 ] && ! [[ "$name" =~ ^[a-z0-9][a-z0-9-]{0,39}\.[a-z0-9][a-z0-9-]{0,39}$ ]]; then
    _die_usage "invalid key '$name': <plugin>.<key>"
  fi
  if [ $# -eq 2 ]; then
    local rest="#{s/(^| )${name/./[.]}=[^ ]*//:$OPT_TAB_STATE}"
    if [ "$value" = --unset ]; then
      _mutate "set-option -wF$TAB_T $OPT_TAB_STATE $(shquote "$rest")"
      _done "key=$(json_string "$name")" "value=null"
      return
    fi
    [[ "$value" =~ ^[A-Za-z0-9._:@%+-]{1,64}$ ]] || _die_usage "invalid value '$value' (see --help)"
    _mutate "set-option -wF$TAB_T $OPT_TAB_STATE $(shquote "$rest $name=$value")"
    _done "key=$(json_string "$name")" "value=$(json_string "$value")"
    return
  fi
  [ -z "$target" ] || target_args=(-t "$target")
  words="$(_tmux_read show-options -wqv ${target_args[@]+"${target_args[@]}"} "$OPT_TAB_STATE")" || exit $?
  printf '%s\n' "$words" | tr ' ' '\n' | want="$name" json="$JSON_OUT" awk -F= '
    BEGIN { want = ENVIRON["want"]; json = ENVIRON["json"] == "true" }
    !/^[a-z0-9][a-z0-9-]*[.][a-z0-9][a-z0-9-]*=[A-Za-z0-9._:@%+-]+$/ { next }
    want != "" && $1 != want { next }
    want != "" && !json { print $2; next }
    !json { print; next }
    { out = out (out == "" ? "" : ",") "\"" $1 "\":\"" $2 "\"" }
    END { if (json) print "{" out "}" }'
}

_tab_layout() {
  case "${1:-}" in
    --help|-h) cat <<'EOF'
Usage: tmuxy tab layout [-t <tab>] [next|even-h|even-v|main-h|main-v|tiled]
       tmuxy tab layout [-t <tab>] <plugin>.<layout>
       tmuxy tab layout [-t <tab>] off

The first form arranges the panes once. A plugin's layout keeps arranging
them as the focus moves and panes come and go, until `off`. `tmuxy plugin
list` shows the layouts there are.

  -t <tab>   the tab: its @id, index or name, or a pane in it (default: yours)
EOF
      return ;;
  esac
  _tab_flag "$@"
  set -- ${TAB_ARGS[@]+"${TAB_ARGS[@]}"}
  local layout="${1:-next}"
  case "$layout" in
    next) _mutate "next-layout$TAB_T" ;;
    even-horizontal|even-vertical|main-horizontal|main-vertical|tiled|even-h|even-v|main-h|main-v)
      _mutate "select-layout$TAB_T $(operand "$layout")" ;;
    off) _mutate "set-option -u -w$TAB_T $OPT_LAYOUT" ;;
    *[!a-z0-9.-]* | .* | *. | *.*.*)
      _die_usage "invalid layout '$layout'. Use next, even-h, even-v, main-h, main-v, tiled, <plugin>.<layout> or off" ;;
    *.*) _mutate "set-option -w$TAB_T $OPT_LAYOUT $(tmux_run_shell_arg "$layout")" ;;
    *) _die_usage "invalid layout '$layout'. Use next, even-h, even-v, main-h, main-v, tiled, <plugin>.<layout> or off" ;;
  esac
  _done "layout=$(json_string "$layout")"
}

_tab_state_verb() {
  case "${1:-}" in
    --help|-h) cat <<'EOF'
Usage: tmuxy tab state [-t <tab>]
       tmuxy tab state [-t <tab>] <plugin>.<key>
       tmuxy tab state [-t <tab>] <plugin>.<key> <value>
       tmuxy tab state [-t <tab>] <plugin>.<key> --unset

What plugins keep on a tab: a plugin's menu item can be checked or greyed out
by it, and it comes back with a saved session. The first form lists it, one
<plugin>.<key>=<value> a line; the second prints one value, or nothing.
A key is up to 40 lowercase letters, digits and dashes; a value is up to 64
letters, digits and any of . _ : @ % + -

  -t <tab>   the tab: its @id, index or name, or a pane in it (default: yours)
EOF
      return ;;
  esac
  _tab_flag "$@"
  _tab_state ${TAB_ARGS[@]+"${TAB_ARGS[@]}"}
}
