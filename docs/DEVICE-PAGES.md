# Device pages

Two browsers cannot use the app, and get a small page of their own instead.

| Address            | Page           | For                                                                                                                                    | It can                                             |
| ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `/?device=ereader` | `ereader.html` | A browser too old for the app: the Kindle Scribe's Silk (Chrome 80) stops at the bundle's first unknown syntax and leaves a black page | Show the active tab, type, tap a pane, switch tabs |
| `/?device=watch`   | `watch.html`   | An Apple Watch: about 208×186 CSS pixels, and no keyboard worth typing on                                                              | Show what each pane is doing, open a pane's text   |

`tmuxy-ui/public/device-redirect.js`, loaded first by `index.html`, makes the choice before the app's bundle runs, and keeps the query. Any other `device` value stays in the app. With none, a watch is recognised by itself: its browser sends an iPhone's user agent, and is the only one of those with no `WebSocket`. An e-reader has to ask.

## What they share

Both live in `tmuxy-ui/src/devices/` and are built on their own for `chrome80` (`vite.devices.config.ts`, run by the UI's `build`) into the app's `dist/`. They reuse the wire decoding and the client model, none of the machines or React.

`devices/liveSession.ts` is the connection. It keeps no model and applies no delta: each `state-update` is answered by a `get_initial_state`, at most once per the page's own interval.

## The e-ink page

It redraws at most every 700 ms, and only changed rows reach the screen (every repaint is an e-ink refresh). The active tab is one black-on-white character grid with box-drawing dividers and an inverted cursor; colour is dropped, bold, underline, inverse and faint kept. A text box with Send, key buttons, a tap on a pane and tab buttons drive it. It reports its size like any client (`set_client_size`), from the cells its font (A−/A+) holds; a larger session scrolls.

## The watch page

It only looks. It never calls `set_client_size`: under the default `smallest` policy a watch would shrink the session for everyone. (With no other client connected, the server's attach alone puts the session at 200×50, as for any client that reports no size; the next client to report one sizes it again.) A tab picked on it moves nobody else; until one is picked it follows the session's active tab.

It opens on the tabs and a map of the tab's panes, each with its command and its state's colour, with a list of the same panes below. A tap opens a pane's text at its last line, wrapped to the watch, with the way back under it. Only what the pane shows now is there, not its scrollback.

**The address bar.** The watch's browser hides it while the page scrolls down. A script's smooth scroll counts, an instant one does not, and one of about 40 pixels brings the bar back. So each view starts with an 80-pixel lead that is scrolled away as it opens, which gives the page 186 pixels of height instead of 156. The bar moves the page as it leaves, and a redraw can stop the scroll short, so the page puts its position right once, when both are still. The watch's `lvh` is its height with the bar, so the page measures the full height itself. The close button and the clock stay: no page can hide them.

**The real width.** Without the `disabled-adaptations` meta tag the watch lays the page out 320 pixels wide and shrinks it.
