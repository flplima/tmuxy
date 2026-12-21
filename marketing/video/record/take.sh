#!/usr/bin/env bash
# Runs inside marketing/box.sh: the web app, and a browser that records it.
set -euo pipefail

mkdir -p ~/bin ~/todo-api ~/.config/tmuxy
ln -s /opt/tmuxy ~/bin/tmuxy
cp /take/plan.md ~/todo-api/
# argv[0] is the name a pane shows.
for name in agent todo-api; do
  printf '#!/bin/bash\nexec -a %s /usr/bin/python3 /take/%s.py "$@"\n' "$name" "$name" >~/bin/$name
  chmod +x ~/bin/$name
done
printf "PS1='\$ '\nunset HISTFILE\nPATH=\$HOME/bin:\$PATH\ncd ~/todo-api\nclear\n" | tee ~/.bashrc >~/.bash_profile
echo "set -g status-right ''" >~/.config/tmuxy/tmuxy.conf
export PATH="$HOME/bin:$PATH" TMUXY_NO_TRACE=1 TMUXY_START_DIR="$HOME/todo-api"

tmuxy server --port 9000 >/out/server.log 2>&1 &
until curl -s -o /dev/null localhost:9000; do sleep 0.2; done
node /take/film.mjs
