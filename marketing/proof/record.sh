#!/usr/bin/env bash
# Record the proof clip: quit tmuxy, attach with plain tmux, same panes.
#
#   marketing/proof/record.sh <out-dir>
#
# The desktop app and an xterm run on a virtual screen, inside a bubblewrap
# box with its own /tmp, home, user name and host name. The box can't see a
# tmux server of yours, and nothing about your machine ends up in the clip.
#
# Needs: bwrap, Xvfb, xterm, xdotool, ffmpeg, tmux, python3, dbus-run-session.
#   TMUXY_APP   the desktop app's binary (default: target/release/tmuxy)
#   EXTRA_ROOT  a folder with usr/bin and usr/lib of packages unpacked by hand
#   FONT_DIR    a folder holding JetBrains Mono
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="${1:?usage: record.sh <out-dir>}"
app="${TMUXY_APP:-$root/target/release/tmuxy}"
fonts="${FONT_DIR:-$HOME/.local/share/fonts}"
extra="${EXTRA_ROOT:-}"

[ -x "$app" ] || { echo "no desktop app at $app (set TMUXY_APP)" >&2; exit 1; }
mkdir -p "$out"
out="$(cd "$out" && pwd)"

passwd="$(mktemp)"
trap 'rm -f "$passwd"' EXIT
echo "dev:x:$(id -u):$(id -g):dev:/home/dev:/bin/bash" >"$passwd"

args=(
  --unshare-pid --unshare-uts --unshare-ipc --unshare-net --hostname demo
  --die-with-parent --new-session --clearenv
  --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind /sys /sys
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --ro-bind "$passwd" /etc/passwd
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /run --tmpfs /home
  --dir /home/dev --dir /run/user
  --ro-bind "$here" /proof --ro-bind "$app" /opt/tmuxy --bind "$out" /out
  --ro-bind-try "$fonts" /home/dev/.local/share/fonts
  # Homebrew on Linux lives under /home.
  --ro-bind-try /home/linuxbrew /home/linuxbrew
  --setenv HOME /home/dev --setenv USER dev --setenv LANG C.UTF-8
  --setenv PATH /opt/extra/usr/bin:/usr/bin:/home/linuxbrew/.linuxbrew/bin
  --chdir /home/dev
)
if [ -n "$extra" ]; then
  args+=(--ro-bind "$extra" /opt/extra)
  args+=(--setenv EXTRA_LIBS /opt/extra/usr/lib/x86_64-linux-gnu)
fi

exec bwrap "${args[@]}" dbus-run-session -- bash /proof/take.sh
