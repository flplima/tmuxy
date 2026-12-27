# Device pages

Two browsers cannot use the app as it is, and get a page of their own.

| Address            | Page           | For                                                                                                                                    | It can                                             |
| ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `/?device=ereader` | `ereader.html` | A browser too old for the app: the Kindle Scribe's Silk (Chrome 80) stops at the bundle's first unknown syntax and leaves a black page | Show the active tab, type, tap a pane, switch tabs |
| `/?device=watch`   | `watch.html`   | An Apple Watch: about 208×186 CSS pixels, and no keyboard worth typing on                                                              | Show what each pane is doing, open a pane's text   |

`tmuxy-ui/public/device-redirect.js`, loaded first by `index.html`, makes the choice before the app's bundle runs, and keeps the query. Any other `device` value stays in the app. With none, a watch is recognised by itself: its browser sends an iPhone's user agent, and is the only one of those with no `WebSocket`. An e-reader has to ask.

## The e-ink page

`tmuxy-ui/src/devices/ereader/`, built on its own for `chrome80` (`vite.ereader.config.ts`, run by the UI's `build`) into the app's `dist/`. It reuses the wire decoding, the client model and `toTmuxCommand`, none of the machines or React. It keeps no model and applies no delta: each `state-update` is answered by a `get_initial_state`, drawn at most every 700 ms, and only changed rows reach the screen (every repaint is an e-ink refresh). The active tab is one black-on-white character grid with box-drawing dividers and an inverted cursor; colour is dropped, bold, underline, inverse and faint kept. A text box with Send, key buttons, a tap on a pane and tab buttons drive it. It reports its size like any client (`set_client_size`), from the cells its font (A−/A+) holds; a larger session scrolls.

## The watch page

`tmuxy-ui/src/devices/watch/`: the app itself, built with it, so what a watch shows is what the web app shows. Only the sidebars are left out. It follows the session: its active tab, its panes, its theme.

**It only looks.** The root is `inert`, so no tap or key reaches the app. The app also sends commands by itself, so its transport (`viewOnlyTransport.ts`) passes on only what reads and answers the rest as done. The viewport is one of the things held back: under the default `smallest` policy a watch would shrink the session for everyone. With no other client connected, the server's attach alone puts the session at 200×50, as for any client that reports no size; the next client to report one sizes it again.

**The size.** The app is laid out at the size its session's grid needs (`FitToSession.tsx`), the page's viewport is set to that width, and the browser shrinks the page to its screen, as it does a page made for a desktop (`fitPage.ts`). The wider the session, the smaller the text.

**The address bar.** The watch's browser hides it while the page scrolls down. A script's smooth scroll counts, an instant one does not, and one of about 40 pixels brings the bar back. So the page starts with a lead worth 80 that is scrolled away as it opens, which leaves the app 186 pixels of height instead of 156. The bar moves the page as it goes, and a change drawn on the way can stop the scroll short, so the page puts its position right once, when both are still. The close button and the clock stay: no page can hide them.

**The font.** The watch's browser loads no web font, so the text is in the system's monospace face and the Nerd Font's icons are missing: the two states that want the user get a sign every font has, a process's icon is left blank, and an icon a program prints shows as an empty box.

**The real width.** Without the `disabled-adaptations` meta tag the watch lays the page out for a screen 320 pixels wide and shrinks it.
