//! `tmuxy plugin new <name>`: a working plugin to start from.

use std::path::{Path, PathBuf};

use super::{new_name_problem, PluginError, Result, TMUXY_VERSION};

fn manifest(name: &str) -> String {
    format!(
        r#"# The plugin manifest: docs/PLUGINS.md in the tmuxy repository lists every key.
[plugin]
api = 1
min_tmuxy = "{TMUXY_VERSION}"
name = "{name}"
version = "0.1.0"
description = "Says hello from a popup"
platforms = ["linux", "macos"]

[[actions]]
id = "hello"
title = "Say hello"
menu = "pane"                          # "app" | "pane" | "selection", or leave it out
surface = "popup"                      # "split" | "tab" | "float" | "popup" | "zoomed" | "none"
size = {{ width = "60%", height = "50%" }}
command = ["bin/hello"]                # an argv inside this directory; never run by a shell
"#
    )
}

const HELLO: &str = r#"#!/usr/bin/env bash
# What a plugin command gets: the environment below, and its own directory as
# the working directory. TMUXY_PLUGIN_CONTEXT_JSON has the pane it is about.
set -euo pipefail
echo "Hello from $TMUXY_PLUGIN_NAME"
echo
echo "target pane:  $TMUXY_TARGET_PANE"
echo "plugin dir:   $TMUXY_PLUGIN_DIR"
echo "config dir:   $TMUXY_PLUGIN_CONFIG_DIR"
echo "context:      $TMUXY_PLUGIN_CONTEXT_JSON"
if [ -n "${TMUXY_SELECTION_FILE:-}" ]; then
  echo "selection:    $(head -c 200 "$TMUXY_SELECTION_FILE")"
fi
echo
read -r -p "Press Enter to close. "
"#;

/// The start of `test/run`, for both kinds of plugin.
const TEST_HEAD: &str = r#"#!/usr/bin/env bash
# Plain bash tests: ./test/run. They run the plugin's commands directly, with
# no tmux server, so they are safe anywhere.
set -uo pipefail
cd "$(dirname "$0")/.." || exit

fails=0
check() { # name, got, want (a part of it)
  case "$2" in
    *"$3"*) echo "ok   $1" ;;
    *)
      echo "FAIL $1"
      echo "       got:  $2"
      echo "       want: $3"
      fails=$((fails + 1))
      ;;
  esac
}

"#;

const TEST_HELLO: &str = r#"export TMUXY_PLUGIN_NAME=__NAME__ TMUXY_PLUGIN_DIR=$PWD TMUXY_PLUGIN_CONFIG_DIR=/tmp
export TMUXY_TARGET_PANE=%1 TMUXY_PLUGIN_CONTEXT_JSON='{"pane":{"id":"%1"}}'
out=$(echo | bin/hello 2>&1)
check "hello exits 0" "exit $?" "exit 0"
check "hello names the plugin" "$out" "Hello from __NAME__"
check "hello gets the pane" "$out" "target pane:  %1"
"#;

const TEST_CLOCK: &str = r#"out=$(bin/clock 2>&1)
check "the clock exits 0" "exit $?" "exit 0"
check "the clock prints a time" "$out" ":"
"#;

const TEST_TAIL: &str = r#"
if command -v tmuxy >/dev/null; then
  out=$(tmuxy plugin check . 2>&1)
  check "the manifest is valid" "exit $?" "exit 0"
  [ "$fails" = 0 ] || echo "$out"
fi

[ "$fails" = 0 ] && echo "all passed"
exit "$((fails > 0))"
"#;

fn license(name: &str) -> String {
    format!(
        r#"MIT License

Copyright (c) the tmuxy-{name} authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"#
    )
}

/// `try_it`: the line that runs what it scaffolded, with its comment.
fn readme(name: &str, try_it: &str) -> String {
    format!(
        r#"# tmuxy-{name}

A [tmuxy](https://tmuxy.sh) plugin.

## Try it while you write it

```sh
tmuxy plugin install --path .      # a live link: edits apply without reinstalling
{try_it}
tmuxy plugin log {name}            # what ran, and how it exited
tmuxy plugin check .               # validate the manifest
./test/run                         # the tests
```

## Publish it

With the [GitHub CLI](https://cli.github.com), from this directory:

```sh
git init && git add . && git commit -m "tmuxy-{name}"
gh repo create tmuxy-{name} --public --source . --push
gh repo edit --add-topic tmuxy-plugin   # lists it in `tmuxy plugin search`
```

The search index picks it up within a few hours. Anyone can install it right
away:

```sh
tmuxy plugin install <owner>/tmuxy-{name}
```

## A compiled plugin

A manifest's `command` is a file in the plugin, so a compiled plugin ships a
small launcher that picks its binary by platform:

```sh
#!/bin/sh
exec "$(dirname "$0")/../dist/{name}-$(uname -s)-$(uname -m)" "$@"
```

## License

[MIT](LICENSE). Change it if you prefer another one.
"#
    )
}

fn preset_manifest(name: &str) -> String {
    format!(
        r#"# A preset plugin: docs/PLUGINS-UI.md in the tmuxy repository lists every key.
[plugin]
api = 1
min_tmuxy = "{TMUXY_VERSION}"
name = "{name}"
version = "0.1.0"
description = "A look for tmuxy"

[[themes]]
id = "{name}"
file = "themes/{name}.css"             # sets only the documented tokens (docs/PLUGIN-API-THEMES.md)

[[presets]]
id = "{name}"
title = "{name}"
file = "presets/{name}.toml"            # a layout, in the shape of ui.toml
theme = "{name}"                        # one of [[themes]], or any theme name ("nord")
"#
    )
}

fn preset_layout(name: &str) -> String {
    format!(
        r#"# Each area's whole list, in order: `tmuxy ui show` prints yours.
[areas."status.right"]
items = ["{name}.clock", "core.status.session", "core.status.host"]

# A preset's own items take the plugin's prefix. An `exec` item runs its
# argv, a file inside the plugin, in the plugin's directory.
[items."{name}.clock"]
kind = "exec"
title = "Clock"
exec = ["bin/clock"]
interval = 30
"#
    )
}

const CLOCK: &str = "#!/bin/sh\n# One line of text, or one JSON object: {\"text\": \"...\", \"class\": \"ok\"}.\nexec date +%H:%M\n";

const THEME: &str = r#"/* A theme sets the tokens of docs/PLUGIN-API-THEMES.md, and may style any
   item through [data-item], [data-area] and [data-class]. */
:root.theme-dark {
  --theme-accent: #c792ea;
}

:root.theme-light {
  --theme-accent: #7e57c2;
}

[data-class='warn'] {
  color: var(--accent-orange);
}
"#;

/// Write `tmuxy-<name>/` under `parent` and return its path: an action to
/// start from, or with `preset` a look (a layout, a theme).
pub fn create(parent: &Path, name: &str, preset: bool) -> Result<PathBuf> {
    if let Some(problem) = new_name_problem(name) {
        return Err(PluginError::Invalid(problem));
    }
    let dir = parent.join(format!("tmuxy-{name}"));
    if dir.exists() {
        return Err(PluginError::Invalid(format!(
            "{} already exists",
            dir.display()
        )));
    }
    let write = |rel: &str, text: &str| -> Result<()> {
        let path = dir.join(rel);
        if let Some(p) = path.parent() {
            std::fs::create_dir_all(p)
                .map_err(|e| PluginError::io(format!("creating {}", p.display()), e))?;
        }
        crate::atomic_write::write_atomic(&path, text)
            .map_err(|e| PluginError::io(format!("writing {}", path.display()), e))
    };
    let (program, test) = if preset {
        write(super::MANIFEST_FILE, &preset_manifest(name))?;
        write(&format!("presets/{name}.toml"), &preset_layout(name))?;
        write(&format!("themes/{name}.css"), THEME)?;
        write("bin/clock", CLOCK)?;
        ("bin/clock", TEST_CLOCK.to_string())
    } else {
        write(super::MANIFEST_FILE, &manifest(name))?;
        write("bin/hello", HELLO)?;
        ("bin/hello", TEST_HELLO.replace("__NAME__", name))
    };
    write("test/run", &format!("{TEST_HEAD}{test}{TEST_TAIL}"))?;
    write("LICENSE", &license(name))?;
    let try_it = match preset {
        true => format!(
            "tmuxy preset apply {name}:{name} # its layout and theme; `tmuxy ui reset` undoes it"
        ),
        false => format!("tmuxy plugin action {name}:hello   # or the pane menu's Plugins submenu"),
    };
    write("README.md", &readme(name, &try_it))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for script in [program, "test/run"] {
            let script = dir.join(script);
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| PluginError::io(format!("chmod {}", script.display()), e))?;
        }
    }
    Ok(dir)
}
