# Desktop-only features

tmuxy is one React UI served two ways: the **web app** (`tmuxy-server`, a
browser tab) and the **desktop app** (`tmuxy-tauri-app`, the same UI in a
WKWebView on macOS or WebKitGTK on Linux, over native IPC). Everything about
tmux — panes, tabs, floats, groups, copy mode, widgets, the CLI — is the same
on both. What follows is the list of things only the desktop app has, and
why: each one needs something a browser tab is not given.

The desktop app runs on **macOS and Linux**. There is no Windows build.

| Feature | Why the web cannot have it | Where it lives |
| --- | --- | --- |
| Trackpad gestures: two-finger slide between tabs, pinch to zoom a pane, pinch in to the "all tabs" view | A page never learns when the fingers leave the trackpad. A slide reaches it as `wheel` events with no phase, and the only sign of a lift is silence — the same silence as fingers resting on the pad, so every web implementation either snaps back under a pause or guesses from a timer. The shell sees the real phases (`NSEvent.phase` / `momentumPhase` on macOS; GTK's smooth-scroll stream and its stop event on Linux) and hands them to the page. | `packages/tmuxy-tauri-app/src/gestures.rs` → `window.tmuxyGesture` → `machines/gestures/gestureActor.ts`; drawn by `GestureStage.tsx` |
| Several GUI windows, with the Window menu and its shortcuts. A window after the first opens on a splash page: a new session on this machine (named, or the next free number), this machine's sessions, and a form for a host over ssh (host and port, user, and an optional password or key passphrase, key file and certificate). A session is joined as a member of its group (its own current tab, which a tab picked there moves: X13), and the window's close ends its client and kills that member (L11); a new one is the user's and outlives the window, though not the window's client; an ssh host attaches that window alone to the remote tmuxy server. The window gets an ssh config of its own (the form's `Host` block ahead of the user's `~/.ssh/config`) and one master connection under `/tmp/tmuxy-ssh-<uid>`, the only one that authenticates: the password reaches it once through an askpass helper reading a private file removed straight after, every tmux call rides it, and the window's close ends it. The control-mode terminal is raw before ssh starts (X12): the master forwards tmux's first lines before ssh's client has left echo mode, and an echo glued tmuxy's commands into them. A host whose key is not known is never trusted on first use: the strict first attempt reads the host's keys (`ssh-keyscan`) and shows the fingerprint of the one ssh asked about, keeping that key alone in a private file beside the window's config (filed under the name and `[host]:port` ssh looks it up by); "Trust and connect" connects checked against that file alone, so a key other than the one shown ends it before a password is sent, and only once the connection is up is the key added to the user's known hosts (hashed when `HashKnownHosts` says so). No fingerprint read, no button: the page says to accept the key with ssh in a terminal; a host behind `ProxyJump` or `ProxyCommand` is refused the same way, since its key cannot be read directly. A master runs on in the background after the app that started it, so its socket is named for the app instance, quitting ends every window's, and opening one first ends any an instance that is gone left behind. `TMUXY_SSH_KNOWN_HOSTS` names a known-hosts file of the setup's own in place of `~/.ssh/known_hosts` (the desktop suite's, `tests/tauri/tauri-app-ssh.test.js`). Each such window has its own tmux target, which every tmux call made for it resolves (`tmuxy_core::session::scoped`); the first window keeps the process-wide one that `tmuxy connect` moves | A browser tab is one window, served by one server. | `packages/tmuxy-tauri-app/src/windows.rs`, `windows/attach.rs`, `windows/ssh_link.rs`, `commands/gui_windows.rs`<br>`components/SplashScreen.tsx`, `components/SplashSshForm.tsx`, `infra/splashWindow.ts`, `components/menus/specs/windowMenu.ts`, `infra/guiWindows.ts` |
| Window styles (iTerm2's set), the native title bar, dragging the window by its status bar | Window chrome belongs to the shell. On macOS the title bar is transparent and full-size — the status bar is the title bar — so "No Title Bar" hides the three window buttons (and the page drops the room it keeps for them) rather than rewriting the window's decorations, which would rebuild the style mask without the full-size-content bit and leave a bare title strip above a pushed-down page. A style change that leaves full screen or a maximized frame waits for that exit to land before it applies. Each applied style is announced to the page as `window-style`. | `packages/tmuxy-tauri-app/src/window_style.rs`, `titlebar.rs`, `components/StatusBar.tsx`, `infra/guiWindows.ts` |
| Window transparency: the desktop behind the chrome, blurred on macOS, once `@tmuxy-opacity` is below 1 (the default, 1, is opaque, with `@tmuxy-blur` off), and View ▸ Enable Window Transparency to turn it off | A page cannot see through its own browser window; the desktop's window is transparent and can put a native blur behind the page. The switch is `@tmuxy-transparency`, remembered in `tmuxy.state.json` in the state dir (unless the user's `tmuxy.conf` sets it, which pins it: the item is greyed out and says so): off, the page paints its surfaces opaque and every window's blur is cleared at once; the opacities and `@tmuxy-blur` keep their values for when it goes back on. | `packages/tmuxy-tauri-app/src/gui/window_setup.rs`, `monitor/emitter.rs` (`TauriSink::appearance`)<br>`packages/tmuxy-ui/src/infra/appearanceManager.ts` |
| Native menus: the menu bar (macOS) and native popups for every context menu (macOS + Linux) — not the session switcher, whose filter box a native popup cannot hold — built from the frontend's menu spec; the in-app menus are the fallback, and what `@tmuxy-native-menus off` keeps | A page has no menu bar and no native popups; the web app draws the same specs with its own floating menu. The desktop sets the bar from the page (`NativeMenuBar`), debounced on the spec's shape and on window focus so the focused window owns it; a popup that is refused falls back to the in-app menu in the same gesture. An item's icon is the in-app menu's own strokes, rasterised in the page in the system's menu text colour — the platform takes a plain bitmap, not a template it recolours — so the bar is rebuilt when the system appearance changes. A native submenu says nothing when it opens, so what a submenu reads on opening (the Window lists, the trace settings) is read when the bar is set and on window focus. | `packages/tmuxy-ui/src/components/menus/specs/` (the specs; `menuBar.ts` derives the bar from the app menu)<br>`packages/tmuxy-ui/src/domain/menus/` (`spec.ts`, `icons.ts`)<br>`packages/tmuxy-ui/src/infra/menus/nativeMenu.ts`, `nativeIcons.ts`<br>`packages/tmuxy-ui/src/components/menus/NativeMenuBar.tsx`, `useNativeMenu.ts`, `menuHost.ts` |
| Other servers in the session menu, and `tmuxy session connect` to add one | A web client is already talking to the one server that serves it. | `components/SessionMenu.tsx` |
| Links opened by the system (browser, viewer), images served over an app scheme | A page may only open a tab; the shell asks the OS. The web app serves the same images over an HTTP route instead. | `infra/openUrl.ts`, `components/terminal/Terminal.tsx` (`tmuxyimg:`) |
| Restart the app | A page can only reload itself. | `infra/guiWindows.ts` (`restartApp`) |
| The `tmuxy` shorthand in `~/.local/bin`, which runs the CLI through the app that was opened last | A page cannot install anything on the machine. The app writes the shorthand on every launch and records its own path in `launcher` in the state dir — this machine's fact, never in the config dir a dotfiles repo may hold — which the shorthand reads, resolving the state dir as the app does. The CLI's scripts are mirrored into the data dir (`~/.local/share/tmuxy/bin`), where the config and the UI name them; an AppImage's own mount point changes on every launch. | `packages/tmuxy-core/src/session/assets.rs` (`refresh_launcher`), `packages/tmuxy-tauri-app/src/cli.rs` |

The switch for all of it is `isTauri()` (`infra/platform.ts`), set from the
Tauri IPC bridge being present; `main.tsx` also marks the document with
`data-desktop` for styling. Nothing else probes the platform.

## App shortcuts

The keys a terminal app answers itself: one table, `packages/tmuxy-ui/src/domain/appShortcuts.ts`, a row per registry action with its Mac and its Linux chord. The keyboard actor runs the action (`packages/tmuxy-ui/src/machines/actors/keyboard/appShortcutKeys.ts`) the way its menu item would, so a close still meets the close guard. The web app runs the same handler: a key the browser keeps never arrives, and one that arrives runs its action and is not also sent to the pane.

**In the menus.** An item whose shortcut works names that chord instead of the tmux binding: in the in-app menus and the palette (`components/menus/specs/layoutMenu.ts`), the desktop's and the web's, and as the item's accelerator in the macOS native menus (`infra/menus/nativeMenu.ts`). An item keeps the tmux binding where the browser keeps the chord (the table's Web column) or a root binding holds the key. The native popups on Linux draw no key at all: the menu library (muda) gives a GTK popup no accelerator group.

| Action id | macOS | Linux (desktop and web) | Web |
| --- | --- | --- | --- |
| `core.tab.new` | Cmd+T | Ctrl+Shift+T | browsers keep both |
| `core.pane.close` (the tab with it when it is the last pane) | Cmd+W | Ctrl+Shift+W | browsers keep both |
| `core.tab.close` | Cmd+Option+W | Ctrl+Shift+Alt+W | yes |
| `core.pane.split-right` | Cmd+D | Ctrl+Shift+D | Chrome keeps both |
| `core.pane.split-below` | Cmd+Shift+D | Ctrl+Shift+Alt+D | Chrome keeps Cmd+Shift+D |
| `core.tab.next` / `core.tab.previous` | Cmd+Shift+] / Cmd+Shift+[ | Ctrl+Shift+] / Ctrl+Shift+[ | Chrome on a Mac keeps them |
| `core.pane.next` / `core.pane.previous` | Cmd+] / Cmd+[ | none: Ctrl+H/J/K/L and Ctrl+arrows | Chrome on a Mac keeps them |
| `core.customize.toggle` | Cmd+, | Ctrl+Shift+, | yes |
| `core.font.bigger` / `smaller` / `reset` | Cmd+= / Cmd+- / Cmd+0 | Ctrl+= / Ctrl+- / none (Ctrl+0 is Show All Tabs) | the browser zooms |
| `core.window.new` | Cmd+N | Ctrl+Shift+N | desktop only |
| `core.window.close` | Cmd+Shift+W | Ctrl+Shift+Q | desktop only |

The rule on Linux is Ctrl+Shift and the Mac's key, Alt standing in for the Mac's second modifier, as in Linux terminals. A plain Ctrl key is never taken (Ctrl+W, Ctrl+T, Ctrl+D, Ctrl+N, Ctrl+] and Ctrl+[ are the program's), and Ctrl+Shift+letter costs a program nothing: tmux gets it as the same Ctrl+letter ([TMUX-KEYS.md](TMUX-KEYS.md)). Ctrl+\_ goes to the pane (readline's undo); only Ctrl+- shrinks the text. Linux closes its window on Ctrl+Shift+Q because Ctrl+Shift+W is the pane's. Super is the window manager's, and a Mac takes no Ctrl+Shift chord. Kept with their own handlers: Cmd+K / Ctrl+Shift+K (palette), Cmd+1…9 / Ctrl+Shift+1…9 (OS windows), Ctrl+1…9 and Ctrl+0 (tabs), Cmd+Enter / Ctrl+Enter (allow the sends), Cmd+A, Cmd+C and Cmd+V; Cmd+Q, Cmd+H and Cmd+M are the OS's.

**Precedence.** A root binding on the key tmux would get wins: the shortcut runs only while the root table has none, checked on every key against the live bindings. That covers the user's `tmuxy.conf` and a plugin's `[[keys]]`, both tmux bindings: `bind -n C-t` takes Ctrl+Shift+T (tmux reads it as C-t), `bind -n M-t` takes Cmd+T (Cmd reaches tmux as Meta). The shipped defaults bind none of them. A key replayed from a preview frame runs no shortcut, and the OS-window ones answer only the real keyboard. On macOS the page answers the key and marks it handled, so the menu bar's accelerator does not run it a second time.

## Trackpad gestures

The pane grid follows the fingers (`GestureStage` writes each step as an inline
`transform`, nothing re-renders), the tab being pulled in is drawn beside it
from its real panes, and the release decides: past the mark the tab switches
at once and the grid runs home; short of it the grid slides back. The
decision and the drawing are `machines/app/actions/gestures.ts` and
`machines/gestures/gestures.ts`; the only thing the shell supplies is _where the fingers
are and when they lift_.

**The contract** (one call per native scroll event the shell claims):

```
window.tmuxyGesture('slide', phase, dx, dy, t)
```

- `phase`: `began` · `changed` · `ended` · `cancelled` · `momentum` ·
  `momentum-ended`. The fingers are on the pad from `began` to `ended` or
  `cancelled`, for as long as that takes — a pause is simply no event. The
  momentum phases are the tail macOS sends after a lift; Linux has none.
- `dx`, `dy`: points, positive when the fingers move right or down (the
  content follows the fingers).
- `t`: the event's own timestamp in seconds, so the speed a release carries
  on at is measured on the device's clock.

**What the shell claims.** A scroll stream whose first steps are horizontal
(the same axis rule the actor used to apply, `|dx| > 1.5·|dy|`) from a
touchpad (`hasPreciseScrollingDeltas` on macOS; a touchpad device on Linux),
while `@tmuxy-gesture-swipe-tabs` is on — the shell reads the flag from the
theme settings it already reads for the blur, each time they are read
(`monitor::TauriSink::appearance`). The claimed events, and the momentum tail
that follows them, never reach the webview: the page does not scroll on
them, and nothing has to `preventDefault`. Vertical scrolls and mouse wheels
are left alone. A slide over a pane whose program tracks the mouse is still
claimed: Ghostty gates its tab switch on that, but Claude Code and nvim track
the mouse, so the gate left most tabs with no slide at all, and what such a
program gives up is only a horizontal two-finger scroll.

**macOS** installs an `NSEvent` local monitor for `.scrollWheel` from Rust
(`objc2-app-kit`): it runs before `-[NSApplication sendEvent:]`, so before
the WKWebView, and returning `nil` is what swallows an event. It does not
consult the Trackpad preference "Swipe between pages": that switch is about
page history, the two-finger scroll arrives whatever it says, and
`@tmuxy-gesture-swipe-tabs` is the one setting for the tab slide. **Linux** connects
`scroll-event` on the WebKitGTK widget: two-finger motion is
`GDK_SCROLL_SMOOTH` ending in a stop event at lift-off, before any kinetic
scrolling, and `Propagation::Stop` is what swallows it.

A pinch needs none of this: WebKit reports it to the page itself as
`gesturestart` / `gesturechange` / `gestureend` with the cumulative scale, and
those have phases. The actor keeps a ctrl+wheel pinch too, which is how
libinput's pinch arrives on WebKitGTK.

The web build runs none of the gesture code: `AppProvider` leaves the
machine's no-op gesture actor in place off the desktop, so the browser keeps
its own wheel, pinch-zoom and history swipe. The Storybook stories under
_Mocked App / Trackpad Gestures_ opt the actor in (`config.desktopGestures`)
and drive it with the shell's own calls, which is how the JS half is tested
on the web build; the native half is covered by the desktop suite.
