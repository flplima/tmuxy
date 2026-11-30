#!/usr/bin/env bash

# Refuse a `pane kill` / `tab kill` that would end a pane saying it is busy,
# as the app's close asks first (`domain/closeGuard.ts`): a state in
# PANE_STATES_BUSY, or a question pending (`@tmuxy-ask` other than an offer).
# $1 is a pane or tab id whose window is listed (empty: the caller's), $2 a
# pane id to keep to (`active`: the one a bare `killp` ends), empty for every
# pane of the window. The caller's own pane is left
# out: a program closing itself knows what it ends. `--force` and
# `@tmuxy-confirm-close off` skip the check. Exits EXIT_FAILED, naming them.
_guard_close() {
  local target="${1:-${TMUX_PANE:-}}" only="$2" force="$3"
  [ "$force" != true ] || return 0
  case "$(_tmux show-options -gqv "$OPT_CONFIRM_CLOSE" 2>/dev/null | tr '[:upper:]' '[:lower:]')" in
    off | false | no | 0) return 0 ;;
  esac
  # `|`, not a tab: `read` merges runs of a whitespace IFS, so an empty state
  # would shift every column after it. No field but the last can hold a `|`
  # (an id, a flag, a state word, base64), and the last keeps the rest.
  local busy=() id active state ask command sep='|'
  while IFS="$sep" read -r id active state ask command; do
    [ -n "$id" ] || continue
    case "$only" in
      "") ;;
      active) [ "$active" = 1 ] || continue ;;
      *) [ "$id" = "$only" ] || continue ;;
    esac
    [ "$id" != "${TMUX_PANE:-}" ] || continue
    case "|$PANE_STATES_BUSY|" in
      *"|$state|"*) busy+=("$id ($command, $state)"); continue ;;
    esac
    if [ -n "$ask" ] && ! printf '%s' "$ask" | base64 -d 2>/dev/null | grep -q '"kind": *"offer"'; then
      busy+=("$id ($command, a question pending)")
    fi
  done < <(_tmux list-panes ${target:+-t "$target"} \
    -F "#{pane_id}$sep#{pane_active}$sep#{$OPT_PANE_STATE}$sep#{$OPT_ASK}$sep#{pane_current_command}" 2>/dev/null)
  [ "${#busy[@]}" -gt 0 ] || return 0
  local list
  list=$(printf '%s, ' "${busy[@]}")
  _fail "$EXIT_FAILED" "would end a busy pane: ${list%, }. Pass --force to close it anyway"
}
