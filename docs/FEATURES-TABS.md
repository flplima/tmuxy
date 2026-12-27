# Features: tabs, sessions, copy mode and widgets

Part of the capability catalog; [FEATURES.md](FEATURES.md) says how to read a row and what checks it.

## Tabs

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | New tab | the strip's + | `tab-new` | `prefix c` `tab c` | `tmuxy tab create` | `tab_create` | — | `tests/2-layout-navigation-overview.test.js`; `tests/19-mcp.test.js › a tab opens in the strip without taking the keyboard, its panes and screen are read back, and closing its pane removes it` |
| T2 | Switch tabs | click a tab; swipe on a trackpad | `tab-next` `tab-previous` `tab-last` | `root C-Tab` `root C-S-Tab` `tab h` `tab l` `tab 1` `tab 2` `tab 3` `tab 4` `tab 5` `tab 6` `tab 7` `tab 8` `tab 9` `app ctrl+1-9` | `tmuxy tab select` `tmuxy tab next` `tmuxy tab prev` | no: nothing moves the user's focus | `@tmuxy-gesture-swipe-tabs` | `tests/2-layout-navigation-overview.test.js` |
| T3 | The tab key table | — | — | `prefix t` | — | no: tmux key tables, for a keyboard | — | `tests/2-layout-navigation-tree-drag.test.js` |
| T4 | Rename a tab | rename in the strip | `tab-rename` | `tab ,` | `tmuxy tab rename` | — | — | `tests/2-layout-navigation-group-drag.test.js` |
| T5 | Close a tab, and the floats opened over it with it | the ✕ at the tab's end (T13), its card's ✕ in the overview | `tab-close` | `tab x` | `tmuxy tab kill` | — | — | `packages/tmuxy-ui/src/stories/TabActions.stories.tsx`; `tests/2-layout-navigation-float-tab-close.test.js › a tab closed by its ✕, then one closed by tmuxy tab kill, each takes its float with it` |
| T6 | Reorder tabs | drag a tab along the strip | — | `app tab <` `app tab >` | — | no: view of the tab strip | — | `tests/2-layout-navigation.test.js` |
| T7 | Tab overview, every tab at once | the grid button; pinch in on a trackpad | `tab-overview` | `app prefix w` `app tab o` `app ctrl+0` | — | no: view of the tab strip | `@tmuxy-tab-overview-cols` `@tmuxy-gesture-pinch-overview` | `tests/2-layout-navigation-overview.test.js` |
| T8 | Preset layouts | — | `view-layout-*` | — | `tmuxy tab layout` | — | — | `tests/cli/cli-tab.test.js` |
| T9 | List tabs | the strip, the tree | — | — | `tmuxy tab list` | `tab_list` | — | `tests/cli/cli-tab.test.js`; `tests/19-mcp.test.js › a tab opens in the strip without taking the keyboard, its panes and screen are read back, and closing its pane removes it` |
| T10 | The tab menu | right-click a tab | `menu-tab` | — | — | no: a menu on screen | — | `packages/tmuxy-ui/src/stories/TabActions.stories.tsx` |
| T11 | A tab's preview on hover | hover a tab | — | — | — | no: view of the tab strip | — | `packages/tmuxy-ui/src/stories/TabPreview.stories.tsx` |
| T12 | The command palette: run any menu item by name, or go to a session, tab or pane | — | `view-palette` `view-go-to` | `app ctrl+shift+k` `app prefix P` `app prefix g` | — | no: a menu on screen | — | `tests/2-layout-navigation-palette.test.js › Ctrl+Shift+K opens it …`, `› a pane in another session: the palette lists it…` |
| T13 | A close button at every tab's end, always there and clickable: dimmed until the pointer is on the tab; `ui.toml` hides it (`core.tab.close-button`). While the tab is working, waiting or failed, its state mark takes the tab's icon's place at its start (`core.tab.icon`), in the icon's box, so the tab keeps its width; the busy spinner is the colour of the tab's name, as the icon is, and the waiting and failed marks keep their colours | click the ✕ at a tab's end | — | — | — | no: a pointer shortcut on the strip; T5 closes a tab | — | `tests/2-layout-navigation-tab-close.test.js › dimmed at rest, lit on the tab, kept while a state takes the icon slot, and a click closes that tab only` |

## Sessions

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | New session | the detached overlay | `session-new` | — | `tmuxy session new` | — | — | `tests/4-session-connectivity-multi.test.js` `tests/4-session-connectivity-last-pane.test.js` `tests/cli/cli-session.test.js` |
| S2 | Rename the session; the status line shows the new name at once | — | `session-rename` | — | `tmuxy session rename` | — | — | `tests/cli/cli-session.test.js`; `tests/4-session-connectivity-rename.test.js › tmuxy session rename in a pane shows the new name on the status line at once` |
| S3 | Detach (the desktop app) | — | `session-detach` | — | — | no: the client's own connection | — | — |
| S4 | Kill the session, after a confirmation (the CLI names the session, with no confirmation) | — | `session-kill` | — | `tmuxy session kill` | — | — | `tests/cli/cli-session.test.js` |
| S5 | Switch sessions | the tree's title | `session:*` | — | `tmuxy session switch` | no: nothing moves the user's focus | — | `tests/4-session-connectivity-multi.test.js`; `tests/tauri/tauri-app-session-menu.test.js › the session menu moves the window to the session picked: the status line and the menu name it, a tab clicked there is selected in it, and picking the first one moves it back` |
| S6 | Save, list, restore and forget snapshots | — | `restore:*` | — | `tmuxy session save` `tmuxy session snapshots` `tmuxy session restore` `tmuxy session forget` | — | — | `tests/15-session-snapshot.test.js` |
| S7 | Attach to another tmux server, over SSH too | the splash's form | `session-connect` `server:*` | — | `tmuxy session connect` `tmuxy connect` | — | — | `tests/tauri/tauri-app-ssh.test.js` |
| S8 | The session menu | — | `menu-session` | — | — | no: a menu on screen | — | — |
| S9 | Size shared by several clients | — | — | — | — | no: the client's own connection | `@tmuxy-size` | `tests/4-session-connectivity.test.js`, `tests/4-session-connectivity-fixed-size.test.js` |
| S10 | Reconnect after a dropped connection | the overlay | — | — | — | no: the client's own connection | — | `tests/4-session-connectivity.test.js` |
| S11 | The activity inbox: every pane that needs you, across sessions, and the jump to the most urgent | — | `view-activity` `view-activity-most-urgent` | — | — | — | — | `tests/4-session-connectivity-activity.test.js` |
| S12 | The inbox's counts on the status line: a warning triangle counts the panes that need you, a circled x the panes that failed; one goes to its pane, more open the inbox | the status line's counts | — | — | — | no: status line display | — | `tests/4-session-connectivity-activity.test.js` |

## Copy mode and scrollback

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | Scroll back | the wheel, a touch drag | — | — | — | no: `pane_capture` reads scrollback | — | `tests/1-input-interaction-mouse.test.js` |
| C2 | Copy mode: move, select, yank, search (`/` `?` `n` `N`, whole scrollback) | — | `pane-copy-mode` | `copy-mode-vi v` `copy-mode-vi V` `copy-mode-vi C-v` `copy-mode-vi y` `copy-mode-vi Escape` `copy-mode-vi q` `copy-mode-vi /` `copy-mode-vi ?` | — | no: `pane_capture` reads scrollback | — | `tests/1-input-interaction-copy.test.js` `tests/1-input-interaction-copy-search.test.js` |
| C3 | Copy what the mouse selects, held to the pane the drag started in | drag, double- or triple-click | `selection-copy` | `copy-mode-vi MouseDragEnd1Pane` `copy-mode MouseDragEnd1Pane` `app Ctrl+Shift+C` | — | no: keyboard and pointer gesture | — | `tests/1-input-interaction-clipboard.test.js`; `tests/1-input-interaction-selection-panes.test.js › a drag that runs into the next pane highlights and copies only the pane it started in, either way`; `tests/1-input-interaction-selection-panes.test.js › text in a float is selected and copied by a drag, a drag that leaves the float stops at its edge, and the float keeps the keyboard`; `tests/11-webkit.test.js › a drag that runs into the next pane highlights and copies only the pane it started in, either way` |
| C4 | Select all the scrollback | — | — | `app Cmd+A` | — | no: keyboard and pointer gesture | — | `tests/1-input-interaction-scrollback-select.test.js` |
| C5 | The selection menu | right-click a selection | — | — | — | no: a menu on screen | — | `tests/1-input-interaction-mouse.test.js` |

## Widgets

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| W1 | Preview a markdown file or a page in a pane | — | `widget:preview-close` | — | `tmuxy open` `tmuxy widget preview` | `open_preview` | — | `tests/14-widget-preview.test.js`; `tests/19-mcp.test.js › a float and a preview open over the tab, the keyboard stays with the user, and both close` |
| W2 | Only a pane that asked draws a widget | — | — | — | — | — | — | `tests/14-widget-authorisation.test.js` |
| W6 | A page or a markdown form talks back: `tmuxy.emit` and form controls type a line into the preview's own pane, which a plugin's handler reads | a page's own button; a form control | — | — | `tmuxy pane listen` | — | — | `tests/14-widget-preview-emit.test.js` |
| W7 | A page gets its data file with no reload: `tmuxy.data` and `tmuxy.onData`, from `page.data.json` beside it or `--data` | — | — | — | `tmuxy open --data` | no: a page reads it, an agent writes the file | `@tmuxy-pane-preview-data` | `tests/14-widget-preview-data.test.js › a write to the data file changes the live page, and the page keeps its own state` |
| W8 | A page keeps a value and its scroll position across a reload and while it is not drawn: `tmuxy.keep` and `tmuxy.view` | — | — | — | — | no: a page keeps its own | — | `tests/14-widget-preview-view.test.js › a page drawn again after its file or the theme changed opens on the tab and the scroll it had` |
| W9 | A page, a user or an agent asks a page's plugin to do one named thing: `tmuxy pane call` runs a method the plugin declares for the page in a pane, its arguments checked first, its stdout the answer; the page's own `tmuxy.call` (no answer) and a titled method's entry in the pane's menu and palette row run the same method | a page's own button (`tmuxy.call`) | `preview-call:*` | — | `tmuxy pane call` | `pane_methods` `pane_call` | `[[methods]]` | `tests/14-widget-preview-call.test.js › the button, the pane menu, the palette and tmuxy pane call each change the same page`; `tests/cli/cli-pane-call.test.js › a method rewrites the data file, and its answer is printed as it is`; `tests/cli/cli-pane-call.test.js › a refused call is exit 2 or 3, says why, and runs nothing`; `packages/tmuxy-server/src/mcp/tests_methods.rs › a_call_answers_with_status_and_output_and_the_page_is_nudged` |
| W10 | An agent reads a page it opened: `pane list --json` gives a page pane its `widget` and `file`, and `pane capture` returns the file as written, with `kind` and the data file's path and value under `--json` | — | — | — | `tmuxy pane list --json` `tmuxy pane capture` | `pane_list` `pane_capture` `pane_wait_for` | `@tmuxy-pane-widget` `@tmuxy-pane-preview` `@tmuxy-pane-preview-data` | `tests/cli/cli-pane-page.test.js › a page prints its file as written, not the widget's marker lines`; `tests/cli/cli-pane-page.test.js › a page pane names its widget and file, a terminal neither, a plain widget only its tag`; `packages/tmuxy-server/src/mcp/tests_page.rs › a_capture_of_a_page_is_its_file_and_its_data_in_read_only_mode_too`; `packages/tmuxy-server/src/mcp/tests_page.rs › a_wait_on_a_page_sees_the_file_change` |
