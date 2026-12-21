#!/usr/bin/env bash
# Record the proof clip: quit tmuxy, attach with plain tmux, same panes.
#
#   marketing/proof/record.sh <out-dir>
#
# Needs: bwrap, Xvfb, xterm, xdotool, ffmpeg, tmux, python3, dbus-run-session.
# marketing/box.sh lists the variables that name the app and the fonts.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
exec "$here/../box.sh" "${1:?usage: record.sh <out-dir>}" "$here" take.sh
