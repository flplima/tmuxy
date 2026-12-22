#!/usr/bin/env bash
# Run a recording script in a bubblewrap box with its own /tmp, home, user name
# and host name. The box can't see a tmux server of yours, and nothing about
# your machine ends up in a clip.
#
#   marketing/box.sh <out-dir> <script-dir> <script> [args...]
#
# The script runs under a session bus, with its folder at /take, this repo at
# /repo (read only), the app at /opt/tmuxy and the output folder at /out.
#   TMUXY_APP   the desktop app's binary (default: target/release/tmuxy)
#   EXTRA_ROOT  a folder with usr/bin and usr/lib of packages unpacked by hand
#   FONT_DIR    a folder holding JetBrains Mono
#   PORT        the port the take serves the web app on (default: 9000)
#   CLAUDE      1 to put Claude Code in the box at /opt/claude, signed in as you.
#               The box then shares your network, and gets the access token of
#               ~/.claude/.credentials.json through a pipe. It gets no refresh
#               token, so it can't sign your own sessions out by using one, and
#               which notices you have already seen.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:?usage: box.sh <out-dir> <script-dir> <script>}"
take="$(cd "${2:?no script folder}" && pwd)"
script="${3:?no script}"
shift 3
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
  --unshare-pid --unshare-uts --unshare-ipc --hostname demo
  --die-with-parent --new-session --clearenv
  --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind /sys /sys
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --ro-bind "$passwd" /etc/passwd
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /run --tmpfs /home
  --dir /home/dev --dir /run/user
  --ro-bind "$take" /take --ro-bind "$root" /repo
  --ro-bind "$app" /opt/tmuxy --bind "$out" /out
  --ro-bind-try "$fonts" /home/dev/.local/share/fonts
  # Chrome and Playwright, for the takes of the web app.
  --ro-bind-try /opt/google /opt/google
  --ro-bind-try "$(realpath "$root/node_modules")" /opt/node/node_modules
  # Homebrew on Linux lives under /home.
  --ro-bind-try /home/linuxbrew /home/linuxbrew
  --setenv HOME /home/dev --setenv USER dev --setenv LANG C.UTF-8
  --setenv PATH /opt/extra/usr/bin:/usr/bin:/home/linuxbrew/.linuxbrew/bin
  --setenv PORT "${PORT:-9000}"
  --chdir /home/dev
)
if [ "${CLAUDE:-}" = 1 ]; then
  claude="$(realpath "$(command -v claude)")"
  args+=(--ro-bind "$claude" /opt/claude/claude --setenv CLAUDE 1)
  # resolv.conf points into /run, which is the box's own.
  args+=(--ro-bind-try /run/systemd/resolve /run/systemd/resolve)
  args+=(--dir /home/dev/.claude --file 3 /home/dev/.claude/.credentials.json)
  exec 3< <(python3 -c 'import json, os, sys, time
path = os.path.expanduser("~/.claude/.credentials.json")
login = json.load(open(path))["claudeAiOauth"]
if login["expiresAt"] / 1000 - time.time() < 3600:
    sys.exit("the Claude sign-in expires within an hour: run claude once to renew it")
# No refresh token, and no plan name for the banner to show.
for key in ("refreshToken", "subscriptionType", "rateLimitTier"):
    login.pop(key, None)
json.dump({"claudeAiOauth": login}, sys.stdout)')
  # Which notices you have seen, so the takes don't show them; nothing else.
  args+=(--file 4 /home/dev/.claude-seen.json)
  exec 4< <(python3 -c 'import json, os, sys
config = json.load(open(os.path.expanduser("~/.claude.json")))
keep = ("seenNotifications", "announcementImpressions", "lastReleaseNotesSeen")
json.dump({k: v for k, v in config.items() if k in keep or k.startswith("hasSeen")}, sys.stdout)')
else
  args+=(--unshare-net)
fi
if [ -n "$extra" ]; then
  args+=(--ro-bind "$extra" /opt/extra)
  args+=(--setenv EXTRA_LIBS /opt/extra/usr/lib/x86_64-linux-gnu)
fi

exec bwrap "${args[@]}" dbus-run-session -- bash "/take/$script" "$@"
