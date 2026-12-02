//! `tmuxy plugin new <name>`: a working plugin to start from.

use std::path::{Path, PathBuf};

use super::{is_valid_name, PluginError, Result, TMUXY_VERSION};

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
surface = "popup"                      # "split" | "tab" | "float" | "popup" | "zoomed"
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
```

## Publish it

Push it to GitHub and add the `tmuxy-plugin` topic to the repository. Anyone
can then install it with:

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
file = "themes/{name}.css"             # sets only the documented tokens (docs/PLUGIN-API.md)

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

const THEME: &str = r#"/* A theme sets the tokens of docs/PLUGIN-API.md, and may style any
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
    if !is_valid_name(name) {
        return Err(PluginError::Invalid(format!(
            "{name:?}: a plugin name is lowercase letters, digits and '-'"
        )));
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
    let program = if preset {
        write(super::MANIFEST_FILE, &preset_manifest(name))?;
        write(&format!("presets/{name}.toml"), &preset_layout(name))?;
        write(&format!("themes/{name}.css"), THEME)?;
        write("bin/clock", CLOCK)?;
        "bin/clock"
    } else {
        write(super::MANIFEST_FILE, &manifest(name))?;
        write("bin/hello", HELLO)?;
        "bin/hello"
    };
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
        let program = dir.join(program);
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| PluginError::io(format!("chmod {}", program.display()), e))?;
    }
    Ok(dir)
}
