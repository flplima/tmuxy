# Features: rendering, the apps, agents and configuration

Part of the capability catalog; [FEATURES.md](FEATURES.md) says how to read a row and what checks it.

## Rich rendering

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | Links: OSC 8, and plain URLs with a modifier | click | — | — | — | no: how a pane is drawn | — | `tests/3-rendering-protocols-links.test.js` |
| R2 | Images: iTerm2, Kitty, Sixel | — | — | — | — | no: how a pane is drawn | — | `tests/3-rendering-protocols-images.test.js` |
| R3 | Unicode, wide and faint text | — | — | — | — | no: how a pane is drawn | — | `tests/3-rendering-protocols-unicode.test.js` |
| R4 | OSC 52 clipboard and OSC 2 titles | — | — | — | — | no: how a pane is drawn | — | `tests/3-rendering-protocols.test.js` |
| R5 | An icon per program | — | — | — | — | no: how a pane is drawn | `@tmuxy-icon-*` | `tests/22-process-icons.test.js` |
| R6 | A program in a pane opens a URL in your browser (`$BROWSER`): at once right after a click or key, else in a notice with an Open button | click Open | — | — | — | — | `BROWSER` | `tests/3-rendering-protocols-browser.test.js` |
| R7 | Paste PNG, JPEG, WebP and GIF images into a pane | browser paste | — | — | — | no: reads the browser's clipboard | — | `tests/1-input-interaction-clipboard.test.js › a PNG from a browser paste reaches a readable file in the pane without submitting it` `tests/1-input-interaction-clipboard.test.js › a JPEG and a PNG pasted at once put both paths on one line, in order, without submitting it` `tests/tauri/tauri-app-paste-image.test.js › a PNG pasted into the desktop app is saved where the pane can read it, and its path is pasted` `tests/tauri/tauri-app-paste-image.test.js › an image on the system clipboard pastes its saved path on Ctrl+V, and text still pastes once` |
| R8 | Drop image files on a Web pane to paste their paths into it, focused or not | drop image files on a pane | — | — | — | no: takes files from the person's machine | — | `tests/1-input-interaction-image-drop.test.js › a PNG dropped on the pane without the keyboard marks that pane and pastes its path there, without submitting it` |

One paste carries up to 8 images at once, each a PNG, JPEG, WebP or GIF; more of them, or a file of another type among them, says so and uploads nothing. `POST /api/paste-image` takes one image's raw body under its own `Content-Type` and returns a JSON `path` with status 201 after writing it, so the browser uploads them one after another and then pastes all the paths, in the clipboard's order and separated by spaces, into the original pane through `/commands`. The desktop app has no HTTP server: its `paste_image` command takes the same raw bytes over IPC, with the type in a `Tmuxy-Image-Type` header, and saves them with the same store and checks (`tmuxy-core/src/paste_image.rs`) in a directory removed when the app quits. On Linux, WebKitGTK's paste event carries no image from the system clipboard, so a paste with neither text nor files has the `paste_clipboard_image` command read the clipboard through GTK: the first of PNG, JPEG, WebP and GIF it offers, as its owner encoded it, saved the same way; a clipboard with no such image pastes nothing. A clipboard with text always pastes the text. If one upload fails, nothing is pasted. Each image is limited to 10 MiB and 40 megapixels, is kept in a private temporary directory and expires after eight hours. The store keeps the 32 newest images: the oldest is removed to make room for a new one. Only the header (signature and dimensions) is checked, not the whole image. An upload still running after 400 ms says "Uploading the screenshot…" ("Uploading 3 images…" for several) until the paths are pasted or an upload fails. The tmux server must be on the same machine and the pane's program must have access to the files.

Image files dragged onto a tiled pane or a float follow the same rules (types, count, limits, notices, one upload at a time; the notices speak of a drop: "Only PNG, JPEG, WebP and GIF images can be dropped here."), and their paths go to the pane under the pointer, which keeps the focus where it was. That pane is outlined while the files are over it. A pane with a question or in copy mode takes none, nor does any pane while the command palette is open. A drop anywhere else in the window, a sidebar or the tab strip included, does nothing, and the page never opens the file. A drag with no files is left to the browser.

On macOS, use the usual Cmd+V to paste images.

## The desktop and phone apps

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | Several windows | — | `menu-window` `window-new` `window-close` `window-focus-*` | `app Cmd+N` `app Cmd+1-9` | `tmuxy gui` | no: the app's own windows and screen | — | `tests/tauri/tauri-app-windows.test.js` |
| D2 | Window styles | — | `menu-window-style` `window-style-*` | — | — | no: the app's own windows and screen | — | `tests/tauri/tauri-app-windows.test.js` |
| D3 | Transparency, blur and dimming | — | `view-transparency` | — | — | no: the app's own windows and screen | `@tmuxy-transparency` `@tmuxy-blur` `@tmuxy-opacity` `@tmuxy-active-pane-opacity` `@tmuxy-inactive-pane-opacity` `@tmuxy-active-text-opacity` `@tmuxy-inactive-text-opacity` | `tests/16-personalization.test.js` |
| D4 | Native menus | — | `menu-app` `menu-edit` | — | — | no: the app's own windows and screen | `@tmuxy-native-menus` | `tests/tauri/tauri-app.test.js` |
| D5 | Restart or quit the app | — | `restart-app` `quit` | — | — | no: quits the person's app | — | `tests/tauri/tauri-app.test.js` |
| D6 | The phone layout: tab strip, 80×25, key row, divider, bottom view | tap, double-tap, hold, slide | — | — | — | no: the app's own windows and screen | — | `tests/12-touch.test.js` |
| D7 | The e-ink page | — | — | — | — | no: the app's own windows and screen | — | `tests/23-kindle.test.js` |
| D8 | Push notifications when a pane needs you | — | `view-notify` | — | — | no: notifications to the person's devices | `@tmuxy-notify` | `tests/20-push.test.js` |
| D9 | Trackpad gestures | slide, pinch | — | — | — | no: the app's own windows and screen | `@tmuxy-gesture-swipe-tabs` | `packages/tmuxy-ui/src/stories/TrackpadGestures.stories.tsx` |
| D10 | The phone's compose sheet: ⌨ held opens the screen to write in with the phone keyboard's corrections, and Send pastes it all into the pane | hold, slide down | — | — | — | no: the app's own windows and screen | — | `tests/12-touch-compose.test.js` |
| D11 | App shortcuts: new tab, close pane or tab, split, next or previous tab and pane, Customize, text size, new or close window, one table per platform ([DESKTOP.md](DESKTOP.md#app-shortcuts)) | — | `tab-new` `pane-close` `tab-close` `pane-split-right` `pane-split-below` `tab-next` `tab-previous` `pane-next` `pane-previous` `view-customize` `window-new` `window-close` | `app Cmd+T` `app Ctrl+Shift+T` `app Cmd+W` `app Ctrl+Shift+W` `app Cmd+D` `app Ctrl+Shift+D` `app Cmd+Shift+]` `app Ctrl+Shift+]` | — | no: the app's own windows and screen | — | `tests/1-input-interaction-keys.test.js › Ctrl+Shift+T opens a tab → Ctrl+Shift+D splits it → Ctrl+Shift+W closes the pane, then the tab` |

## Agents and the CLI

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | Status | — | — | — | `tmuxy info` | `status` | — | `tests/cli/cli-info.test.js` |
| A2 | The agent guide | — | — | — | `tmuxy skill` | no: the CLI's guide; tools describe themselves | — | `tests/cli/cli-help.test.js` |
| A3 | Coding agents' hooks and skill | — | — | — | `tmuxy agent install` `tmuxy agent uninstall` `tmuxy agent status` | no: machine setup, run by a person | — | `tests/cli/cli-agent.test.js` |
| A4 | The MCP endpoint | — | — | — | `tmuxy mcp` | no: prints the endpoint a client already has | — | `tests/19-mcp.test.js` |
| A5 | A safe raw tmux command | — | — | — | `tmuxy run` | — | — | `tests/cli/cli-run.test.js` |
| A6 | Reap orphan shells | — | — | — | `tmuxy cleanup` | no: machine setup, run by a person | — | `tests/cli/cli-cleanup.test.js` |
| A7 | The web server | — | — | — | `tmuxy server` `tmuxy server install` `tmuxy server uninstall` `tmuxy server status` | no: machine setup, run by a person | — | `tests/cli/cli-server.test.js` |
| A8 | Traces | — | `menu-debug` `trace-enabled` `trace-level` `trace-open` `trace-copy-path` `debug-copy-state` `trace-copy-share` | — | `tmuxy trace` | — | — | — |
| A9 | Plugins: actions, links, keys, themes, CLI verbs | — | — | — | `tmuxy plugin` | — | — | `tests/17-plugins.test.js` |
| A10 | Copy a bug report snippet | — | `debug-copy-report` | — | — | no: copies to the person's clipboard | — | `tests/26-bug-report.test.js` |
| A11 | Start an agent in a pane of your own tab with its task, and return once it is ready | — | — | — | `tmuxy agent spawn` `tmuxy agent start` | — | — | `tests/21-agent-spawn.test.js` |
| A12 | Wait for agents in panes to stop, by their state | — | — | — | `tmuxy agent wait` | — | — | `tests/21-agent-states.test.js` |
| A13 | An agent's report of what it did, for whoever started it | — | — | — | `tmuxy pane report` | — | — | `tests/21-agent-spawn.test.js` |
| A14 | Bring an exited agent back into the same conversation | the pane menu's Revive Agent Session | `pane-revive` | — | `tmuxy agent revive` | — | — | `tests/25-agent-lifecycle.test.js` |
| A15 | Fork an agent's conversation into a new worktree and tab | — | — | — | `tmuxy agent fork` | — | — | `tests/24-agent-fork.test.js` |
| A17 | Post to a Claude Code session's inbox instead of typing (a spike, off by default) | — | — | — | `tmuxy pane send` | — | `@tmuxy-send-inbox` | `tests/cli/cli-agent.test.js` |

## Configuration and themes

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K1 | Config files, reloaded live | — | `session-reload-config` | — | `tmuxy config reload` `tmuxy config init` `tmuxy config paths` `tmuxy config doctor` `tmuxy config use-tmux-conf` `tmuxy config check` | no: the person's settings | `~/.config/tmuxy/tmuxy.conf` | `tests/16-personalization.test.js` |
| K2 | Themes, light and dark | — | `menu-theme` `theme-mode-*` `theme-set-*` | — | — | no: the person's settings | `~/.config/tmuxy/themes/` | `tests/16-personalization.test.js` |
| K3 | Custom CSS and CSS variables | — | — | — | — | no: the person's settings | `~/.config/tmuxy/custom.css` `@tmuxy-css-*` | `tests/16-personalization.test.js` |
| K4 | Text size | ctrl+wheel | `menu-view` `view-font-bigger` `view-font-smaller` `view-font-reset` | `app Cmd+=` `app Cmd+-` `app Cmd+0` | — | no: the person's settings | — | `packages/tmuxy-ui/src/stories/ThemesAndMenus.stories.tsx` |
| K5 | Blinking cursor | — | `view-cursor-blink` | — | — | no: the person's settings | `@tmuxy-cursor-blink` | `packages/tmuxy-ui/src/stories/CursorBlink.stories.tsx` |
| K6 | Animations | — | — | — | — | no: the person's settings | `@tmuxy-animations` | — |
| K7 | Profiles: named sets of the menus' settings, one per session | — | `menu-profiles` `profile-use-*` `profile-*` | — | — | no: the person's settings | — | `tests/29-profiles.test.js` |
| K8 | Where every key binding comes from | — | — | — | `tmuxy keymap` | no: the person's settings | — | `tests/cli/cli-keymap.test.js` |
| K9 | The layout of the menus, bars and panels, from a file, read and changed from the CLI | — | — | — | `tmuxy ui` `tmuxy ui show` `tmuxy ui items` `tmuxy ui hide` `tmuxy ui unhide` `tmuxy ui move` `tmuxy ui reset` `tmuxy ui schema` | no: the person's settings | `~/.config/tmuxy/ui.toml` | `ui_verbs.rs › ui_show_prints_every_area_and_who_set_what`, `› ui_edits_refuse_what_ui_toml_sets_and_name_what_is_not_there` |
| K10 | The menus from the layout: hide, reorder, rename, gate and add entries, submenus and separators in `ui.toml`; hide an entry from the app, and forget what the app hid | — | `menu-customize` `menu-customize-hide` `hide-*` `menus-reset` | — | — | no: the person's settings | `~/.config/tmuxy/ui.toml` | `tests/16-personalization-menus.test.js › ui.toml hides an entry and adds one that runs, live…` |
| K11 | Run any action from the CLI or a tmux key binding, list the actions, and read what a `when` sees | — | — | — | `tmuxy ui actions` `tmuxy ui context` `tmuxy ui run` | no: the app's own windows and screen | — | `ui_run_verbs.rs › ui_actions_lists_every_action…`, `› ui_context_prints_what_tmux_knows_of_a_pane`, `› ui_run_leaves_the_request_for_the_app…` |
| K12 | The status line from the layout: move or hide its parts, add buttons, tmux format text, a script's output on an interval, and values pushed from the CLI | click an action item | — | — | `tmuxy ui set` `tmuxy ui explain` | no: status line display | `~/.config/tmuxy/ui.toml` | `tests/16-personalization-status.test.js › ui.toml adds text, exec and pushed items…` |
| K13 | The top bar, the tabs, the pane headers and the overview cards from the layout: hide or move their parts, add top bar and header buttons, and tmux format text expanded for each tab or pane | click an action item | — | — | — | no: the app's own windows and screen | `~/.config/tmuxy/ui.toml` | `tests/16-personalization-bars.test.js › ui.toml hides the latency badge, adds an overview button…` |
| K14 | A plugin's items in the layout, and presets: a look to apply, preview or export as a plugin | — | — | — | `tmuxy preset` `tmuxy preset list` `tmuxy preset apply` `tmuxy preset export` | no: the person's settings | a plugin's `[ui]` and `[[presets]]` | `tests/16-personalization-plugins.test.js › a linked plugin adds a status item and a menu entry; its preset moves the item; removed, both go` |
| K15 | Customize the chrome from the app, in a pane of its own (one a session, in a tab named Customize while it holds the pane, with the widget's cog in the tab's hover card): per area, hide, show, reorder or move items, add one it can take, reset one area or all; built-in presets (`core:minimal`, `core:tmux-classic`, `core:cockpit`) | the panel's buttons and Move to; drag a row by its grip to another place or area; the pane's ✕ closes it | `view-customize` | — | `tmuxy ui run core.customize.toggle` `tmuxy ui hide` `tmuxy ui move` `tmuxy ui reset` | no: the person's settings | the state layer, `tmuxy.state.json` key `ui` | `tests/16-personalization-customize.test.js › a Customize tab: edit the bars, select it again, split it, close it, open it, reload, reset`; `packages/tmuxy-ui/src/components/customize/Customize.stories.tsx › ControlsLineUp`; `tests/16-personalization-customize.test.js › drag rows by their grip: reorder a bar, move to another bar, refuse, cancel, keep over a reload`; `tests/16-personalization-customize.test.js › the Customize tab is named for its pane while it holds it, and its hover card shows the widget`; `tests/16-personalization-phone.test.js › Customize opens as a tab of its own, and a tap there hides a key`; `session_snapshot/tests_restore.rs › a_restore_runs_a_customize_pane_and_keeps_its_word`; `preset_verbs.rs › a_built_in_preset_applies_with_no_plugin_and_resets` |
| K16 | The phone's bottom sheet and key row from the layout: hide or reorder the sheet's views and add a `list` panel; hide, reorder or add keys that run any action | tap a key or a view's tab | — | — | `tmuxy ui hide` `tmuxy ui move` `tmuxy ui reset` | no: the phone's own screen | `~/.config/tmuxy/ui.toml`, areas `phone.bottom` and `phone.keys` | `tests/16-personalization-phone.test.js › ui.toml hides a sheet view, reorders the keys and adds one that opens a tab`, `tests/16-personalization-phone.test.js › held sideways, an emptied key row leaves its height to the terminal` |
