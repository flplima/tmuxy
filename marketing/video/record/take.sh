#!/usr/bin/env bash
# Runs inside marketing/box.sh: the web app, Claude Code, and a browser that
# records them. Its arguments are the scenes film.mjs records.
set -euo pipefail

mkdir -p ~/bin ~/todo-api ~/.config/tmuxy
ln -s /opt/tmuxy ~/bin/tmuxy
cp -R /take/project/. ~/todo-api/
cp /repo/marketing/proof/project/server.py ~/todo-api/
cp /repo/packages/tmuxy-ui/scripts/demo-showcase/{icat,nyan-cat.gif} ~/todo-api/
# argv[0] is the name a pane shows.
printf '#!/bin/bash\nexec -a todo-api /usr/bin/python3 -u ~/todo-api/server.py\n' >~/bin/todo-api
chmod +x ~/bin/todo-api
printf "PS1='\$ '\nunset HISTFILE\nPATH=\$HOME/bin:\$PATH\ncd ~/todo-api\nclear\n" | tee ~/.bashrc >~/.bash_profile
echo "set -g status-right ''" >~/.config/tmuxy/tmuxy.conf
# Two screens on one session: the same grid on both, scaled to fit each.
if [ "${1:-}" = sync ]; then
  echo "set -g @tmuxy-size 88x19" >>~/.config/tmuxy/tmuxy.conf
fi
export PATH="$HOME/bin:$PATH" TMUXY_NO_TRACE=1 TMUXY_START_DIR="$HOME/todo-api"

if [ "${CLAUDE:-}" = 1 ]; then
  # Agent teams are still behind a flag. No MCP servers: your account's
  # connectors stay out of the takes.
  printf '#!/bin/bash\nexport CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 DISABLE_AUTOUPDATER=1\nexec -a claude /opt/claude/claude --model sonnet --strict-mcp-config "$@"\n' >~/bin/claude
  chmod +x ~/bin/claude
  # A first run with nothing to ask: no theme picker, the folder trusted, and
  # the notices you have seen already seen here too.
  python3 - <<'EOF'
import json, pathlib
home = pathlib.Path.home()
config = json.loads((home / ".claude-seen.json").read_text())
config.update(hasCompletedOnboarding=True, lastOnboardingVersion="99.0.0", theme="dark")
config.update(hasResetAutoModeOptInForDefaultOffer=True)
config["projects"] = {str(home / "todo-api"): {"hasTrustDialogAccepted": True}}
(home / ".claude.json").write_text(json.dumps(config))
EOF
  # tmuxy's hooks, then reading and testing may run without asking: the edits
  # and the deploy still ask.
  tmuxy agent install claude >/out/agent-install.log 2>&1
  python3 - <<'EOF'
import json, pathlib
path = pathlib.Path.home() / ".claude/settings.json"
settings = json.loads(path.read_text()) if path.exists() else {}
reads = ["python3 -m unittest*", "cat *", "ls *", "head *", "tail *", "grep *", "echo *"]
# A fix made with sed would ask as a shell line, not as a diff.
settings["permissions"] = {
    "allow": [f"Bash({c})" for c in reads],
    "deny": ["Bash(sed *)"],
    "defaultMode": "default",
}
settings.update(spinnerTipsEnabled=False, skipAutoPermissionPrompt=True)
path.write_text(json.dumps(settings, indent=2))
EOF
  # One run first, so what Claude Code says on its first start is said here.
  (cd ~/todo-api && claude -p 'Reply with ok.' </dev/null >/out/warm-up.log 2>&1)
fi

tmuxy server --port "$PORT" >/out/server.log 2>&1 &
until curl -s -o /dev/null "localhost:$PORT"; do sleep 0.2; done
if [ "${1:-}" = explore ]; then
  sleep infinity
fi
node /take/film.mjs "$@"
