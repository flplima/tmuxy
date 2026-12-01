# `tmuxy ui` reference

Generated from `--help` by `node bin/ci/cli-reference.mjs`; the other commands are in [CLI.md](CLI.md).

## `tmuxy ui`

```text
The layout of the menus, bars and panels: show it, hide, unhide or move an item, reset the app's changes. Backs `tmuxy ui`

Usage: tmuxy-server ui [OPTIONS] <COMMAND>

Commands:
  show     The resolved layout: every area's items, in order. An empty area is drawn by tmuxy's built-in default
  items    Every item: its id, kind, the layer that defined it and the areas it is in
  schema   The JSON Schema of a layout file (ui.toml), generated from the code
  actions  Every action an item can name: id, title, the key bound to it, and who defines it (core, or the plugin's name)
  context  The context keys a `when` reads, as tmux knows them for a pane. The keys only the app knows (desktop, web, phone, sidebar.*, selection, pane.state, pane.widget) are left out
  run      Run an action in the app attached to the session, as its menu entry would: any tmux key binding can then reach it. Every client of the session that shows its page runs it
  hide     Take an item out of an area, or with no --area out of every area. Refused for an item ui.toml sets
  unhide   Undo a hide: the item comes back where it was, or into --area
  move     Put an item into an area (last, unless placed), out of every other
  reset    Forget the app's own changes to the layout (hide, unhide, move), for one area or all of them. ui.toml is left alone
  set      Push a value into a `text` or `exec` item: every app attached shows it within a second, until the next value or --clear
  explain  Every dynamic item (`text`, `exec`): what it shows, where it was defined, and for an `exec` item its last run, how long it took and how often it failed
  help     Print this message or the help of the given subcommand(s)

Options:
      --json  Answer in JSON
  -h, --help  Print help
```

### `tmuxy ui show`

```text
The resolved layout: every area's items, in order. An empty area is drawn by tmuxy's built-in default

Usage: tmuxy-server ui show [OPTIONS]

Options:
      --origin  Name the layer that set each id and key: ui.defaults.toml, state (the app's own changes) or ui.toml
      --json    Answer in JSON
  -h, --help    Print help
```

### `tmuxy ui items`

```text
Every item: its id, kind, the layer that defined it and the areas it is in

Usage: tmuxy-server ui items [OPTIONS]

Options:
      --json  Answer in JSON
  -h, --help  Print help
```

### `tmuxy ui schema`

```text
The JSON Schema of a layout file (ui.toml), generated from the code

Usage: tmuxy-server ui schema [OPTIONS]

Options:
      --json  Answer in JSON
  -h, --help  Print help
```

### `tmuxy ui actions`

```text
Every action an item can name: id, title, the key bound to it, and who defines it (core, or the plugin's name)

Usage: tmuxy-server ui actions [OPTIONS]

Options:
      --json  Answer in JSON
  -h, --help  Print help
```

### `tmuxy ui context`

```text
The context keys a `when` reads, as tmux knows them for a pane. The keys only the app knows (desktop, web, phone, sidebar.*, selection, pane.state, pane.widget) are left out

Usage: tmuxy-server ui context [OPTIONS]

Options:
      --pane <PANE>  The pane; the caller's when absent
      --json         Answer in JSON
  -h, --help         Print help
```

### `tmuxy ui run`

```text
Run an action in the app attached to the session, as its menu entry would: any tmux key binding can then reach it. Every client of the session that shows its page runs it

Usage: tmuxy-server ui run [OPTIONS] <ACTION> [ARGS]...

Arguments:
  <ACTION>   The action id (`tmuxy ui actions` lists them)
  [ARGS]...  The action's args, as key=value

Options:
      --pane <PANE>  The pane it acts on; the active one when absent
      --json         Answer in JSON
  -h, --help         Print help
```

### `tmuxy ui hide`

```text
Take an item out of an area, or with no --area out of every area. Refused for an item ui.toml sets

Usage: tmuxy-server ui hide [OPTIONS] <ITEM>

Arguments:
  <ITEM>

Options:
      --area <AREA>
      --json         Answer in JSON
  -h, --help         Print help
```

### `tmuxy ui unhide`

```text
Undo a hide: the item comes back where it was, or into --area

Usage: tmuxy-server ui unhide [OPTIONS] <ITEM>

Arguments:
  <ITEM>

Options:
      --area <AREA>
      --json         Answer in JSON
  -h, --help         Print help
```

### `tmuxy ui move`

```text
Put an item into an area (last, unless placed), out of every other

Usage: tmuxy-server ui move [OPTIONS] --area <AREA> <ITEM>

Arguments:
  <ITEM>

Options:
      --area <AREA>
      --before <BEFORE>  Just before this item
      --after <AFTER>    Just after this item
      --first            First in the area
      --json             Answer in JSON
  -h, --help             Print help
```

### `tmuxy ui reset`

```text
Forget the app's own changes to the layout (hide, unhide, move), for one area or all of them. ui.toml is left alone

Usage: tmuxy-server ui reset [OPTIONS] [AREA]

Arguments:
  [AREA]

Options:
      --json  Answer in JSON
  -h, --help  Print help
```

### `tmuxy ui set`

```text
Push a value into a `text` or `exec` item: every app attached shows it within a second, until the next value or --clear

Usage: tmuxy-server ui set [OPTIONS] <ITEM>

Arguments:
  <ITEM>  A `text` or `exec` item (`tmuxy ui items` lists them)

Options:
      --text <TEXT>              What the item shows. Empty hides it
      --tooltip <TOOLTIP>        Shown on hover
      --class <CLASS>            One word of a-z, 0-9 and -, set as the item's data-class for a theme
      --percentage <PERCENTAGE>  0 to 100, for a theme that draws the item as a meter
      --clear                    Forget the pushed value: the item shows what tmux or its command gives it again
      --json                     Answer in JSON
  -h, --help                     Print help
```

### `tmuxy ui explain`

```text
Every dynamic item (`text`, `exec`): what it shows, where it was defined, and for an `exec` item its last run, how long it took and how often it failed

Usage: tmuxy-server ui explain [OPTIONS]

Options:
      --json  Answer in JSON
  -h, --help  Print help
```
