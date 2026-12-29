Every subcommand and flag of `tmuxy plugin` and `tmuxy server`. The rest of the CLI is on [[CLI Reference]].

The flags common to every command (targets, `--json`, exit codes) are on [[CLI Reference]].

## plugin

Install, list, update and remove plugins, and run their actions. See [[Plugins]].

| Command                                          | What it does                                                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tmuxy plugin install [source]`                  | Install by index name, from GitHub `<owner/repo[/subdir][@ref]>`, or link a folder with `--path`. With no source, install exactly what `plugins.json` lists |
| `tmuxy plugin search [query]`                    | Search the plugin index                                                                                                                                     |
| `tmuxy plugin list [--json]`                     | The installed plugins                                                                                                                                       |
| `tmuxy plugin update [name]`                     | Move plugins to the latest commit of their ref. Asks again                                                                                                  |
| `tmuxy plugin remove <name>`                     | Uninstall a plugin. Its config stays unless `--purge`                                                                                                       |
| `tmuxy plugin config <name> [key [value]]`       | List, read or set a plugin's settings                                                                                                                       |
| `tmuxy plugin path <name>`                       | Where a plugin is installed                                                                                                                                 |
| `tmuxy plugin action <plugin>:<id> [-- args...]` | Run an action on a pane                                                                                                                                     |
| `tmuxy plugin log <name>`                        | What a plugin ran, and how it exited                                                                                                                        |
| `tmuxy plugin check [dir]`                       | Validate a plugin folder's manifest and commands. Default `.`                                                                                               |
| `tmuxy plugin new <name>`                        | Write `tmuxy-<name>/` to start from                                                                                                                         |
| `tmuxy plugin <verb> [args...]`                  | An installed plugin's own command                                                                                                                           |

| Flag             | Applies to           | Meaning                                                                   |
| ---------------- | -------------------- | ------------------------------------------------------------------------- |
| `--path <DIR>`   | install              | Link a local folder, used in place                                        |
| `--yes`          | install, update      | Do not ask. Needs a `--sha` for every commit fetched                      |
| `--sha <COMMIT>` | install, update      | A commit you reviewed. Once per commit the gate shows, or comma-separated |
| `--purge`        | remove               | Also delete the plugin's config folder                                    |
| `--force`        | remove               | Also remove the plugins that depend on it                                 |
| `--unset`        | config               | Put the setting back to its default                                       |
| `--pane <PANE>`  | action               | The pane it is about. Default: the caller's                               |
| `--wait`         | action               | Wait for the command and exit with its status                             |
| `-f`, `--follow` | log                  | Keep printing as it grows                                                 |
| `-j`, `--json`   | every plugin command | Answer in JSON                                                            |

A secret setting with no value is read from the terminal with echo off. Without a terminal, `install` needs `--yes` and a `--sha` for each commit.

## server

`tmuxy server [options]` starts the web server.

| Flag                    | Meaning                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port <PORT>`         | Port to listen on. Default `9000`                                                                                                                  |
| `--host <HOST>`         | Address to listen on. Default `127.0.0.1`. Any other address needs `--password`, or `--no-auth`                                                    |
| `--password <PASSWORD>` | Require HTTP Basic auth with this password (any username). Falls back to `TMUXY_PASSWORD`. Prefer the variable, which keeps the secret out of `ps` |
| `--no-auth`             | Serve a non-loopback `--host` with no password. Anyone who can reach the port gets a shell as you                                                  |
| `--allowed-host <HOST>` | A hostname requests may use besides loopback, such as a reverse proxy's public name. Repeatable. Also `TMUXY_ALLOWED_HOSTS`, comma-separated       |
| `--no-restore`          | Start a missing session empty even when a snapshot exists. Also `TMUXY_NO_RESTORE=1`                                                               |
| `--dev`                 | Development mode (proxy to the Vite dev server)                                                                                                    |
| `--trace [<PATH>]`      | Write a local action trace. Off by default on release builds. `DO_NOT_TRACK=1` or `TMUXY_NO_TRACE=1` force it off                                  |

| Command                             | What it does                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `tmuxy server stop`                 | Stop the running server                                                                               |
| `tmuxy server status [--json]`      | Whether it runs, and whether the service is installed and active                                      |
| `tmuxy server install`   | Keep the server running at login (and at boot on Linux), as a systemd user service or a launchd agent |
| `tmuxy server uninstall` | Stop the service and remove the file `install` wrote                                                  |

`server install` takes `--port <PORT>` (default `9000`), `--host <HOST>` (default `127.0.0.1`), `--allowed-host <HOST>`, `--no-linger` (on Linux, the service then runs only while you are logged in), `--dry-run` and `--json`. A non-loopback `--host` needs a line `TMUXY_PASSWORD=<secret>` in `server.env` in tmuxy's config folder, with mode `0600`. `tmuxy config paths` shows where. `server uninstall` takes `--dry-run` and `--json`.

## See also

- [[CLI Reference]]
- [[Sub-agents]]
- [[Plugins]]
- [[Remote Access]]
