# Features

Everything a user or an agent can do in tmuxy, one row per capability, with how each surface reaches it and the test that holds it. [INVARIANTS.md](INVARIANTS.md) is the engine's promises; this is the user's. [NON-GOALS.md](NON-GOALS.md) is what tmuxy leaves out. The flags of each CLI verb are in [CLI.md](CLI.md).

The catalog is in three parts: panes, groups, floats and sidebars here; tabs, sessions, copy mode and widgets in [FEATURES-TABS.md](FEATURES-TABS.md); rendering, the desktop app, agents and the CLI, and configuration in [FEATURES-APP.md](FEATURES-APP.md).

## Reading a row

| Column | What it holds |
| --- | --- |
| `Id` | A stable id, by domain: `P` panes, `G` groups, `F` floats, `B` sidebars, `T` tabs, `S` sessions, `C` copy mode and scrollback, `W` widgets, `R` rich rendering, `D` the desktop and phone apps, `A` agents and the CLI, `K` configuration and themes |
| Mouse / UI | What a pointer, finger or trackpad does |
| Menu | The item's id in the app, pane, tab, window or selection menu, or a submenu's, as the action registry lists them in `packages/tmuxy-core/assets/ui-actions.json`; `prefix*` for items built at run time |
| Keybinding | A default tmux binding as `<table> <key>` (`prefix -`, `pane x`, `root C-h`, `copy-mode-vi v`), from `tmuxy.defaults.conf`; a key the app answers itself as `app <keys>` |
| CLI | The `tmuxy <noun> <verb>` that does it |
| MCP | The [MCP](MCP.md) tool that does it; `no: <reason>` when it is deliberately not one; `—` while undecided |
| Config / Tag | The `@tmuxy-*` option or `~/.config/tmuxy/` file that turns it on or shapes it |
| Enforced by | The E2E suite, CLI suite or story that exercises it; `—` where nothing does yet |

## How it stays true

`bin/ci/features-catalog.mjs` and `bin/ci/features-mcp.mjs`, part of `npm run check:policy`, read the code and these docs and fail in both directions:

| When | What fails |
| --- | --- |
| A menu item, default binding, CLI verb or user option is added with no row naming it | the code side: the item is listed with where to add it |
| A row names a menu id, binding, CLI verb or option the code no longer has | the catalog side: the row is listed |
| An MCP tool has no row naming it, or a row names a tool the server lacks | the MCP side |
| A new row leaves `MCP` empty or `—` | the ratchet: `mcpUndecided` in `bin/ci/ratchets.json` counts the `—` rows and only goes down |
| An `Enforced by` cell names a test by `file › title` that does not exist | `bin/ci/invariant-enforcers.mjs`, as for INVARIANTS.md |

App-answered keys (`app …`), mouse gestures and `Enforced by` paths are not read from code; a path is checked to exist.

## Adding a feature

Start from a scaffold: it writes the repeated parts so that the policy check passes, then prints what is left. `--help` lists its flags.

| Command | Writes |
| --- | --- |
| `npm run new:verb -- <pane\|tab> <verb>` | the dispatch case with its `--help`, `--json` and argument handling, the help line, a CLI test (leading dash, trailing `;`, closed target) and the row here |
| `npm run new:option -- <name>` | the `@tmuxy-*` constant, its shipped default, its row in `docs/wiki/Configuration.md`, a CLI test of the default and the row here |

Each needs the row's `MCP` answer up front (`--mcp`; an option defaults to not a tool). A new menu item has no scaffold.

## Panes

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Split below | — | `pane-split-below` | `prefix -` `prefix "` `pane -` | `tmuxy pane split` | `pane_split` | — | `tests/2-layout-navigation-panes.test.js`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P2 | Split right | — | `pane-split-right` | `prefix \|` `prefix \` `prefix %` `pane \|` | `tmuxy pane split` | `pane_split` | — | `tests/2-layout-navigation-panes.test.js`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P3 | Focus a neighbour | click a pane | — | `root C-h` `root C-j` `root C-k` `root C-l` `root C-Left` `root C-Down` `root C-Up` `root C-Right` `pane h` `pane j` `pane k` `pane l` | `tmuxy pane select` `tmuxy nav left` `tmuxy nav right` `tmuxy nav up` `tmuxy nav down` | no: nothing moves the user's focus | — | `tests/2-layout-navigation-groups.test.js` |
| P4 | Next or previous pane | — | `pane-next` `pane-previous` | — | `tmuxy nav next` `tmuxy nav prev` | — | — | `tests/cli/cli-nav.test.js` |
| P5 | Resize | drag a divider | — | `prefix H` `prefix J` `prefix K` `prefix L` `pane H` `pane J` `pane K` `pane L` | `tmuxy pane resize` | — | — | `tests/2-layout-navigation-zoom-drag.test.js` |
| P6 | Swap two panes | drag a pane onto another | `pane-swap-prev` `pane-swap-next` | `prefix >` `prefix <` `pane >` `pane <` | `tmuxy pane swap` | — | — | `tests/2-layout-navigation-zoom-drag.test.js › drag a pane onto another: resting swaps both panes, and their drawn boxes trade places` |
| P7 | Mark a pane, then swap or join with it | the MARKED badge | `pane-mark` `pane-unmark` `pane-swap-marked` `pane-join-marked` | `pane m` | — | — | — | `tests/2-layout-navigation-panes.test.js` |
| P8 | Join a pane from another tab | drag a pane onto a tab in the strip | — | `prefix j` `pane g` | — | — | — | `tests/2-layout-navigation-zoom-drag.test.js` |
| P9 | Move a pane to a new tab | drag it onto the empty strip | `pane-move-new-tab` | `pane b` | `tmuxy pane break` | — | — | `tests/2-layout-navigation-zoom-drag.test.js` |
| P10 | Zoom | double-click a header; pinch on a trackpad | `view-zoom` | `pane z` | `tmuxy pane zoom` | no: nothing moves the user's focus | `@tmuxy-gesture-pinch-zoom` | `tests/2-layout-navigation-zoom-drag.test.js` |
| P11 | Close | the header's ✕ | `pane-close` | `pane x` | `tmuxy pane kill` | `pane_kill` | `@tmuxy-confirm-close` | `tests/2-layout-navigation-close.test.js › the header's ✕ closes the right pane → its copy folds to the right edge and fades while the left pane grows → only the left pane is left`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P12 | Rename | rename in the header | `pane-rename` | `pane ,` | — | — | — | `packages/tmuxy-ui/src/stories/InlineRename.stories.tsx` |
| P13 | Clear the screen | — | `pane-clear` | — | — | — | — | — |
| P14 | Stack a tab's panes: the other rows fold to cards in a band two rows tall, the open row keeps the rest | click a collapsed row | `tab-stack-toggle` | `pane s` `pane S` | — | — | — | `tests/2-layout-navigation-panes.test.js` `tests/2-layout-navigation-stack.test.js › two rows stacked → PANE mode s adds a third…` |
| P15 | Run a command in a new pane, and wait for it | — | — | — | `tmuxy pane run` `tmuxy pane wait` | `pane_wait_for` | `@tmuxy-label` | `tests/cli/cli-pane.test.js`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P16 | List panes | the sidebar tree | — | — | `tmuxy pane list` | `pane_list` | — | `tests/cli/cli-pane.test.js`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P17 | Read a pane's screen | — | — | — | `tmuxy pane capture` | `pane_capture` | — | `tests/cli/cli-pane.test.js`; `tests/19-mcp.test.js › a tab opens in the strip without taking the keyboard, its panes and screen are read back, and closing its pane removes it` |
| P18 | Type or paste into a pane, asked first when it is another's | the send question's buttons | `pane-paste` `selection-send-keys` `view-send-ask` | `app Cmd+Enter` | `tmuxy pane send` `tmuxy pane paste` | `pane_send_keys` | `@tmuxy-send-ask` `@tmuxy-send-allow` `@tmuxy-send-allow-into` | `tests/13-send-permission.test.js`; `tests/19-mcp.test.js › a split appears, a send waits for the user to allow it, the output is read back, the pane closes` |
| P19 | Show what a pane is doing | the state mark on its header and tree row | — | — | `tmuxy pane state` | — | `@tmuxy-pane-state` | `tests/21-agent-states.test.js` `tests/cli/cli-agent.test.js › pane state sets only the caller's own pane…` |
| P20 | Say how a pane comes back after a restore | — | — | — | `tmuxy pane restore-cmd` | — | `@tmuxy-pane-restore` | `tests/15-session-snapshot.test.js` |
| P21 | The pane menu | a header's icon or right-click | `menu-pane` | — | — | no: a menu on screen | — | `packages/tmuxy-ui/src/stories/PaneHeaderActions.stories.tsx` |
| P22 | The prefix and the pane key table | — | — | `prefix C-a` `prefix a` `prefix p` | — | no: tmux key tables, for a keyboard | — | `tests/2-layout-navigation-tree-drag.test.js` |
| P23 | Your own rules for what a caller may type into another pane: refuse it, or always ask | — | — | — | `tmuxy config permissions` | no: the person's rules over agents | `~/.config/tmuxy/permissions.json` | `tests/cli/cli-guest-verbs.test.js` |
| P24 | A send that waits in line for a busy pane; list the line, take one back | — | — | — | `tmuxy pane queue` | — | — | `tests/cli/cli-send.test.js` |
| P25 | A script or an agent asks the person a question over a pane, answered on any client, and gets the answer | the question's buttons, its text field, dismiss | — | `app Enter` `app Escape` | `tmuxy pane ask` | no: MCP clients ask in their own UI | — | `tests/13-pane-ask.test.js` |
| P26 | Close a pane, or a tab's only pane, with Ctrl+C at an empty shell prompt | — | — | `app C-c` | — | no: keyboard and pointer gesture | — | `tests/1-input-interaction-ctrl-c.test.js` |
| P27 | Jump between the shell's prompts, and copy the newest command's output (OSC 133) | — | `pane-prompt-previous` `pane-prompt-next` `pane-copy-last-output` | — | — | no: a menu on screen | — | `tests/1-input-interaction-prompts.test.js › the menu goes to the previous prompt and back…`, `› in copy mode [ and ] move the cursor from prompt to prompt` |
| P28 | Move a stack's folded row among its cards, a row of two side by side as one card | drag a folded card in the fold area: a line shows where it goes, the cards slide | — | — | — | no: a pointer gesture | — | `tests/2-layout-navigation-stack.test.js › four rows stacked → the nearest card dragged up between the first two…` |
| P29 | Take a stack's folded row into the open row beside its pane, or fold a pane of the open row back into the cards | Shift-drag a folded card onto the open row: a ghost on the half it takes; Shift-drag a pane into the fold area: a ghost card where it goes | — | — | — | no: a pointer gesture | — | `tests/2-layout-navigation-stack.test.js › four rows stacked → the nearest card Shift-dragged onto the open row’s right half…`, `› two rows stacked → the folded card Shift-dragged onto the open pane’s right half…` |

## Groups

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | Group a pane with another (members become header tabs) | drag a pane onto a header | `pane-add-to-group` | `prefix =` `pane =` | `tmuxy pane group` | — | — | `tests/2-layout-navigation-groups.test.js` |
| G2 | Switch, reorder or take out a member | click or drag a header tab | — | — | `tmuxy pane group` | — | — | `tests/2-layout-navigation-group-drag.test.js` |
| G3 | Group a whole tab, or ungroup it | — | — | — | `tmuxy pane group` | — | — | `tests/8-pane-group-tab.test.js` |
| G4 | Join a pane to a group, or take a member out, with Shift held: a ghost of the new tab, or of the pane on its half, shows where it lands | Shift-drag a pane onto another, or a member's tab out onto a pane | — | — | — | no: a pointer gesture; an agent groups with `tmuxy pane group` | — | `tests/2-layout-navigation-group-shift-drag.test.js › Shift-drag a pane onto another: a ghost tab splits its header…` |

## Floats

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | Float a pane over its tab | ✕, a click on the backdrop, or Escape (passed through when alternate screen or mouse tracking is active) closes it | — | `pane f` | `tmuxy pane float` | `pane_float` | — | `tests/2-layout-navigation-float.test.js`; `tests/19-mcp.test.js › a float and a preview open over the tab, the keyboard stays with the user, and both close`; `tests/2-layout-navigation-float-tab-close.test.js › with a newer session on the server, prefix p f floats over this tab and nav left reaches this sidebar` |
| F2 | A drawer from an edge | — | — | — | `tmuxy pane float` | `pane_float` | — | `tests/cli/cli-pane-float.test.js`; `tests/19-mcp.test.js › a float and a preview open over the tab, the keyboard stays with the user, and both close` |
| F3 | Floats belong to their tab | — | — | — | — | — | — | `tests/2-layout-navigation-float-scope.test.js` |

## Sidebars

| Id | Feature | Mouse / UI | Menu | Keybinding | CLI | MCP | Config / Tag | Enforced by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | The tree of sessions, tabs and panes | peek on hover, click to dock, drag the edge | — | `app prefix s` | `tmuxy widget tree` | — | — | `tests/2-layout-navigation-tree.test.js` |
| B2 | Move panes and tabs in the tree | drag a row | — | — | — | — | — | `tests/2-layout-navigation-tree-drag.test.js` |
| B3 | The right sidebar, a dock for a shell | click to dock | — | `app prefix S` | — | — | — | `tests/2-layout-navigation-dock.test.js` |
| B4 | The keys view | — | — | `app prefix ?` | — | — | — | `tests/2-layout-navigation-tree-drag.test.js` |
| B5 | More than one panel in a sidebar: a list a script prints, a program in a pane, a page, your own or a plugin's | the switcher in the column's title | — | — | `tmuxy ui run core.sidebar.left.show-panel id=<panel>` | no: the app's own windows and screen | `ui.toml` `sidebar.left` / `sidebar.right`, `@tmuxy-sidebar-panel` | `tests/16-personalization-panels.test.js › a list panel joins the left sidebar…`, `› a pane panel runs its program in the right column…`, `› a page panel shows its file in the preview frame…`; `tests/16-personalization-plugin-panels.test.js › a linked plugin's pane panel shows its program in the sidebar…` |
