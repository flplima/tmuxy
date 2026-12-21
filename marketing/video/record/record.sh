#!/usr/bin/env bash
# Record the clips the film shows on its screens into marketing/video/clips.
#
#   marketing/video/record/record.sh [work-dir]
#
# Needs: bwrap, ffmpeg, tmux, python3, dbus-run-session, and Google Chrome in
# /opt/google. The quit clip is cut from the proof take (marketing/proof).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="${1:-$(mktemp -d)}"
mkdir -p "$work"
"$here/../../box.sh" "$work" "$here" take.sh
cp "$work"/*.mp4 "$here/../clips/"
