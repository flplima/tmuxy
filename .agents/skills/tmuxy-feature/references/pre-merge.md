# Pre-merge matrix and docs

Part of [tmuxy-feature](../SKILL.md). Walk it before the PR is called ready. Each row came from fixes that landed after a feature merged. Command per CI job: `docs/CI-TRIAGE.md`.

## UI changes

| # | Case | How | Check |
| --- | --- | --- | --- |
| 1 | Phone, 390 by 844, touch, upright and sideways | A suite in the `tests/12-touch*` family with `phoneContext` from `tests/helpers/phone.js`; a story with the `phoneLayout` config. Look at it too | [memory only] the `touch` job runs only what is written |
| 2 | Phone keyboard | Letters arrive as input events with no keydown; a question or overlay must claim them. A tap on a button must not steal or drop the keyboard. A focused field is at least 16px, or iOS zooms the page | [memory only] |
| 3 | Phone gestures | Two fingers stay the browser's pinch; a hold, swipe or scroll view can always be left; a pinched viewport does not squeeze the layout | [memory only] |
| 4 | WebKit | Focus moves collapse the selection; clipboard and popups need a gesture. Cover them in `tests/11-webkit.test.js` | [memory only] the `webkit` job runs only that file; never install Playwright browsers locally |
| 5 | Firefox | No suite runs it: check by hand what depends on selection, clipboard or key events | [memory only] |
| 6 | Desktop | Native menus and IPC: `npm run test:tauri` when the shell is touched | [enforced by `bin/ci/mirrors.json`] IPC command names; behaviour by the `desktop` job |
| 7 | Unfocused and background | The thing on an unfocused pane, a background tab, a float, a pane group member, a zoomed pane, a narrow pane | [memory only] |
| 8 | Look | Light and dark theme, terminal font and size, nothing clipped | [memory only] |

## Anything that prints or binds

| # | Case | How | Check |
| --- | --- | --- | --- |
| 9 | tmux 3.2a (the floor) | `TMUXY_E2E_TMUX_BIN` naming a build of it before `npm run test:e2e`, or after a push: `gh workflow run nightly-tmux-matrix.yml -f version=3.2a --ref <branch>` | [memory only] per commit CI runs the pin, plus 3.4 for a few suites |
| 10 | tmux 3.8 (Homebrew's) | The same with `version=3.8`: new default bindings, JSON window layout, changed notifications | [memory only] |

## CLI and hooks

| # | Case | How | Check |
| --- | --- | --- | --- |
| 11 | macOS | bash 3.2, BSD `ps`, `sed` and `stat`, no `/proc`, login shell named `-zsh`, Application Support paths. Add a CLI test that fakes the macOS answer | [memory only] the `macos-tests` job runs the CLI suite as written |
| 12 | The caller | From a shell prompt, from a script, from an agent's hook, outside tmux, from a background tab. The pane keeps its program name while the CLI runs | [memory only] |

## Lifecycle

| # | Case | Expect | Check |
| --- | --- | --- | --- |
| 13 | The pane closes mid-action | No answer taken from another pane; waiters end with an error | [memory only] |
| 14 | The sender dies (kill, SIGHUP, closed terminal) | What it put on screen or in options comes down by itself, and prior state returns | [memory only] |
| 15 | A second window or client | Both show it, one answer wins, a late client gets it in its first state | [memory only] |
| 16 | Session switch and back | Nothing of the old session lingers or is applied to the new one | [memory only] |
| 17 | Reconnect and server restart | State is rebuilt from tmux, not from memory | [memory only] |
| 18 | Busy pane or program in front | Keys do not reach the shell behind an overlay | [memory only] |

A bug found on one of these seams cites a row of `docs/INVARIANTS.md` in its commit, or adds one.

## Docs by kind

`docs/FEATURES*.md` takes a row for every user-visible capability. Each doc stays under 20,000 bytes, prose and tables only.

| Kind | Update |
| --- | --- |
| CLI verb | `docs/CLI.md` (generated), `docs/FEATURES.md` or its companions, `.agents/skills/tmuxy/SKILL.md`, `docs/MCP.md` if exposed, the topic doc, `docs/ARCHITECTURE-INDEX.md` for a new concern |
| Menu item or key | `docs/FEATURES.md` and companions, `docs/TMUX-CONFIG.md`, `docs/wiki/Keybindings.md`, `docs/PHONE.md`, `docs/DESKTOP.md`, `README.md` if it names the key |
| Option or tag | `packages/tmuxy-core/assets/config-README.md`, `docs/TMUX-CONFIG.md`, `docs/TMUX-TAGS.md`, `docs/FEATURES-APP.md`, `docs/PLUGIN-API.md` if public |
| Wire field | `docs/DATA-FLOW.md`, `docs/STATE-MANAGEMENT.md` |
| Backend request | `docs/DATA-FLOW.md`, `docs/SECURITY.md` and companions, `docs/TELEMETRY.md` for any connection, `docs/INVARIANTS.md` for a new promise |
| Widget | `docs/ARCHITECTURE-WIDGETS.md`, `docs/SECURITY-WIDGETS.md`, `docs/FEATURES-TABS.md`, `docs/TMUX-TAGS.md` |
| Terminal protocol | `docs/RICH-RENDERING.md`, `docs/SECURITY-CONTENT.md`, `docs/TMUX-VERSION-BUGS.md`, `docs/MOUSE.md` or `docs/TMUX-KEYS.md` for input |
