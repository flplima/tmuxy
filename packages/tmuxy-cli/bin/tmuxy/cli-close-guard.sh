#!/usr/bin/env bash

# Refuse a `pane kill` / `tab kill` that would end a pane saying it is busy,
# as the app's close asks first (`domain/closeGuard.ts`): a state in
# PANE_STATES_BUSY, or a question pending (`@tmuxy-ask` other than an offer).
# $1 is a pane or tab id whose window is listed (empty: the caller's), $2 a
# pane id to keep to (`active`: the one a bare `killp` ends), empty for every
# pane of the window. The caller's own pane is left
# out: a program closing itself knows what it ends. Then every installed
# plugin's guard for the close (`tmuxy plugin guard pane.close|tab.close`,
# through the verbs binary) may object; with no binary (the in-browser
# guests) there are no plugins to ask. `--force` and
# `@tmuxy-confirm-close off` skip both. Exits EXIT_FAILED, naming them.
_guard_close() {
  local target="${1:-${TMUX_PANE:-}}" only="$2" force="$3"
  [ "$force" != true ] || return 0
  case "$(_tmux show-options -gqv "$OPT_CONFIRM_CLOSE" 2>/dev/null | tr '[:upper:]' '[:lower:]')" in
    off | false | no | 0) return 0 ;;
  esac
  # `|`, not a tab: `read` merges runs of a whitespace IFS, so an empty state
  # would shift every column after it. No field but the last can hold a `|`
  # (an id, a flag, a state word, base64), and the last keeps the rest.
  local busy=() closing="" id active state ask command sep='|' target_args=()
  [ -z "$target" ] || target_args=(-t "$target")
  while IFS="$sep" read -r id active state ask command; do
    [ -n "$id" ] || continue
    case "$only" in
      "") ;;
      active) [ "$active" = 1 ] || continue ;;
      *) [ "$id" = "$only" ] || continue ;;
    esac
    # The pane a guard is asked about: the one closing, or one in the tab.
    [ -n "$closing" ] || closing="$id"
    [ "$id" != "${TMUX_PANE:-}" ] || continue
    case "|$PANE_STATES_BUSY|" in
      *"|$state|"*) busy+=("$id ($command, $state)"); continue ;;
    esac
    if [ -n "$ask" ] && ! printf '%s' "$ask" | base64 -d 2>/dev/null | grep '"kind": *"offer"' >/dev/null; then
      busy+=("$id ($command, a question pending)")
    fi
  done < <(_tmux list-panes ${target_args[@]+"${target_args[@]}"} \
    -F "#{pane_id}$sep#{pane_active}$sep#{$OPT_PANE_STATE}$sep#{$OPT_ASK}$sep#{pane_current_command}" 2>/dev/null)
  local event=tab.close objections=() line
  if [ -n "$only" ]; then
    event=pane.close
    [ "$closing" != "${TMUX_PANE:-}" ] || closing=""
  fi
  if [ -n "$closing" ] && find_server_cmd 2>/dev/null; then
    # One objection a line on stdout; a binary without the verb, or a target
    # gone, prints nothing there.
    while IFS= read -r line; do
      [ -z "$line" ] || objections+=("$line")
    done < <("${SERVER_CMD[@]}" plugin guard "$event" "$closing" 2>/dev/null)
  fi
  [ "${#busy[@]}" -gt 0 ] || [ "${#objections[@]}" -gt 0 ] || return 0
  local list reasons=()
  if [ "${#busy[@]}" -gt 0 ]; then
    list=$(printf '%s, ' ${busy[@]+"${busy[@]}"})
    reasons+=("would end a busy pane: ${list%, }")
  fi
  if [ "${#objections[@]}" -gt 0 ]; then
    list=$(printf '%s; ' ${objections[@]+"${objections[@]}"})
    reasons+=("a plugin objects: ${list%; }")
  fi
  list=$(printf '%s; ' ${reasons[@]+"${reasons[@]}"})
  _fail "$EXIT_FAILED" "${list%; }. Pass --force to close it anyway"
}
