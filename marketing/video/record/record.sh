#!/usr/bin/env bash
# Record the clips the films show on their screens into marketing/video/clips,
# one box per scene, with Claude Code signed in as you (see marketing/box.sh).
#
#   marketing/video/record/record.sh [scene...]
#
# Scenes: needs-you phone sync preview mouse team float (default: all). Needs bwrap,
# ffmpeg, tmux, python3, dbus-run-session, Claude Code and Google Chrome in
# /opt/google. The quit clip is cut from the proof take (marketing/proof).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
[ $# -gt 0 ] || set -- needs-you phone sync preview mouse team float
for scene in "$@"; do
  work="$(mktemp -d)"
  CLAUDE=1 PORT="${PORT:-9093}" "$here/../../box.sh" "$work" "$here" take.sh "$scene"
  cp "$work"/*.mp4 "$here/../clips/"
  rm -rf "$work"
done
