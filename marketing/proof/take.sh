#!/usr/bin/env bash
# The take itself, run inside the box by record.sh. One recording, no cut.
set -euo pipefail

W=1280
H=800
export DISPLAY=:7 GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1
# WebKitGTK paints a blank window on a virtual screen without this.
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export TMUXY_NO_DESKTOP_ENTRY=1 TMUXY_NO_TRACE=1 TMUXY_START_DIR="$HOME/todo-api"
start=0

# Seconds since the recording began, for the captions.
mark() { echo "$1 $(python3 -c "import time; print(round(time.time() - $start, 2))")" >>/out/marks.txt; }

until_true() { # until_true <what> <command...>
  local what="$1" i
  shift
  for ((i = 0; i < 150; i++)); do
    "$@" >/dev/null 2>&1 && return 0
    sleep 0.1
  done
  echo "timed out waiting for $what" >&2
  exit 1
}
shot() { ffmpeg -v error -y -f x11grab -video_size ${W}x$H -i $DISPLAY -frames:v 1 "/out/$1.png"; }
t() { tmux -L tmuxy "$@"; }
typed() { xdotool type --delay 65 "$1"; }

app_gone() { ! kill -0 "$app" 2>/dev/null; }
test_plain_client() { t list-clients -F '#{client_control_mode}' | grep -x 0 >/dev/null; }

rm -f /out/marks.txt
mkdir -p ~/todo-api ~/.config/tmuxy
cp /proof/project/* ~/todo-api/
# tmux starts login shells, xterm does not: both read the same few lines.
printf "PS1='\$ '\nunset HISTFILE\ncd ~/todo-api\nclear\n" | tee ~/.bashrc >~/.bash_profile
# The defaults print user@host on the right.
echo "set -g status-right ''" >~/.config/tmuxy/tmuxy.conf

Xvfb $DISPLAY -screen 0 ${W}x${H}x24 >/dev/null 2>&1 &
until_true "the screen" xdotool getdisplaygeometry

# The plain terminal waits behind the app the whole time.
LD_LIBRARY_PATH="${EXTRA_LIBS:-}" xterm -fa 'JetBrains Mono' -fs 13 -bg '#000000' -fg '#d8d8d8' \
  -b 14 -bw 0 +sb -geometry 113x30+0+0 -T terminal >/dev/null 2>&1 &
until_true "the terminal" xdotool search --name '^terminal$'
term=$(xdotool search --name '^terminal$' | head -1)
xdotool windowsize "$term" $W $H windowmove "$term" 0 0

/opt/tmuxy gui >/out/app.log 2>&1 &
app=$!
until_true "the session" t has-session
until_true "the window" xdotool search --onlyvisible --class tmuxy
win=$(xdotool search --onlyvisible --class tmuxy | tail -1)
xdotool windowsize "$win" $W $H windowmove "$win" 0 0 windowraise "$win" windowfocus "$win"
until_true "the app to draw its pane" test -n "$(t list-clients)"
sleep 3

# Three panes, made with the keys a person would press.
xdotool key ctrl+a backslash && sleep 1.2
xdotool key ctrl+a minus && sleep 1.2
xdotool key ctrl+h && sleep 0.5
typed "python3 server.py" && xdotool key Return && sleep 0.5
xdotool key ctrl+l && sleep 0.3 && xdotool key ctrl+k && sleep 0.5
typed "python3 import.py" && xdotool key Return && sleep 0.5
xdotool key ctrl+j && sleep 0.5
xdotool mousemove 900 640
sleep 1.5
shot 0-app
t list-panes -a -F '#{pane_id} #{pane_pid} #{pane_current_command}' >/out/panes-before.txt

ffmpeg -v error -y -f x11grab -framerate 30 -video_size ${W}x$H -i $DISPLAY \
  -c:v libx264 -preset ultrafast -qp 0 /out/take.mkv &
recorder=$!
start=$(python3 -c 'import time; print(time.time())')
mark running
sleep 3.5

# Quit from the app's own menu.
xdotool mousemove --sync 24 18 && sleep 0.4 && xdotool click 1 && sleep 1
xdotool mousemove --sync 62 235 && sleep 0.8
mark quit
xdotool click 1
until_true "the app to exit" app_gone
sleep 0.5
t list-clients >/out/clients-after-quit.txt

# A bare terminal, and the command from the README.
xdotool windowfocus "$term" mousemove 1000 700
sleep 1.4
mark attach
typed "tmux -L tmuxy attach"
sleep 0.7
xdotool key Return
until_true "the plain client" test_plain_client
mark attached
sleep 6
t list-panes -a -F '#{pane_id} #{pane_pid} #{pane_current_command}' >/out/panes-after.txt
shot 2-attached
mark end
kill -INT $recorder
wait $recorder || true

# The clip is only true if these are the same processes.
diff /out/panes-before.txt /out/panes-after.txt
[ ! -s /out/clients-after-quit.txt ]
echo "proof: same panes, same processes, no tmuxy running"
