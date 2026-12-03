# The Phone Layout

How tmuxy lays itself out on a phone, upright and held sideways, and what a
finger does there. The state is the `phone` slice of the app machine and the
size actor ([STATE-MANAGEMENT-ACTORS.md](STATE-MANAGEMENT-ACTORS.md)); the
E2E suites are `tests/12-touch*.test.js` ([TESTS-E2E.md](TESTS-E2E.md)).

```
 upright                          held sideways
+--------------------------+     +-----------------------------------+
| tabs           + [all]   |     | tabs                     + [all]  |
+--------------------------+     +--------+----------------+--------+
| panes (80 x 24)          |     | menu   | panes (80 x 24)| side   |
| tmux status line         |     | tree   | status line    | pane   |
| keys 6 x 2               |     |        |                |        |
+--------------------------+     +--------+----------------+--------+
/          ====            \     | keys 12 x 1                       |
| sheet, handle on top     |     +-----------------------------------+
| Menu | Tree | Side pane  |
| the view in front        |
+--------------------------+
```

## Layout

On a phone (`(pointer: coarse), (max-width: 600px)`, or the `phoneLayout` config override a story uses) the size actor sends `SET_PHONE_LAYOUT` and the machine fixes every `SET_TARGET_SIZE` at 80 × 24: the window is never sized to the screen. Instead the cell shrinks until 80 columns span the pane container exactly (`infra/dom/phoneLayout.ts`), which on a phone has 4px of padding each side so the grid's outer borders stay on screen; `SET_CHAR_SIZE` carries the grid's own font size, which `App.tsx` scopes to the terminal so the chrome keeps its size. The layout is then the desktop's tab strip along the top, the terminal under it with tmux's line in the chrome's type (the host at the left edge, the session at the right, a mode's chip alone in a mode), and under that, in order, the key row and the bottom view as a sheet with its handle — a section each below.

### The tab strip

The strip (`components/phone/PhoneTabStrip.tsx`) is the desktop's own tabs and the buttons at their right end (`StatusBar.tsx`'s `TabStripActions`): paging the strip when the tabs outgrow it, + for a new tab and the all-tabs view, a notch under the chrome's size (11px names in a 30px strip, a tab still a thumb's height), inset 4px as the grid is. It leaves out what a phone has elsewhere or not at all: the sidebar toggles and titles (no sidebars), the app menu and the link's round trip (the bottom view's, held sideways the left column's). A tap on a tab selects it; the tree lists the same tabs and a slide on the terminal switches them too. A finger does not hover: a tab's preview card and the buttons' tooltips wait for a mouse (a focus opens one only when it is `:focus-visible`, a keyboard's, never the focus a tap gives a button: `components/Tooltip.tsx`), and the strip's hover colours apply only under `(hover: hover)`, so a tapped tab is not left lit.

### The keys

The key row (`components/phone/KeyRow.tsx`: the area `phone.keys` of the layout, by default twelve `core.phone.key.*` items in two rows of six, edge to edge, each key 32px tall in the chrome's 14px type and the whole width a tap target, on the terminal's own background (the theme's `--term-background`, black in the default theme) with no background of its own, and pressed (under the finger, or latched) in the theme's accent with its terminal background as the text — esc, tab, ctrl and alt, whose latches go through `infra/dom/keyLatch.ts` for the next key from the row or the phone keyboard; the prefix key, which presses the bindings' prefix as one chord and is drawn latched while the prefix is armed, a second tap cancelling it; the ⌨ key, the one thing that puts the phone's keyboard up or away, and held, the compose sheet (below); then the arrows, which repeat while held and hand over to the arrow a finger slides onto (`components/phone/keyRepeat.ts`), enter, and the mic, which listens until the speaker pauses and types what it heard into the pane as the phone keyboard would, through the browser's speech recognition (`infra/dictation.ts`); a second tap stops it early, and a microphone the site may not use, a missing one or a browser with no recogniser says so in a notice). `ui.toml` and View > Customize… hide, reorder and add keys ([CUSTOMIZATION.md](CUSTOMIZATION.md)): a key is an `action` item, the row's own keys run the `core.keys.*` actions, and a `user.*` key runs any action, as a bar's button does; the row stays in rows of six, every key a row high, and an empty area draws no row.

### The compose sheet

Held for a hold's time (`HOLD_MS`, as a hold on the terminal), ⌨ opens the compose sheet (`components/phone/ComposeSheet.tsx`) over the whole screen, sized to what the phone keyboard leaves (`--app-top`, `--app-height`). Its bar says where Send goes, `Send to pane %N - <program>` (tmux's `pane_current_command`, not the pane's title), with × at its right end. It is a real textarea in 17px type, which a phone does not zoom into, with the keyboard's autocorrect, suggestions and autocomplete on: the hidden input the terminal types through turns them off, as a terminal must, and the keyboard actor leaves a form control alone. The sheet opens as the hold is reached; its text box takes the focus on the release, since a phone puts its keyboard up only for a focus inside a touch. Send, at the bottom right just above the keyboard, pastes all of it into the active pane at once (`TmuxOp.PasteText`, a bracketed paste where the program asked for one, so a shell runs none of the lines by itself) and closes the sheet. Dragging its bar down past a quarter of its height, or flicking it (`domain/sheetSwipe.ts`), closes it without sending, and so does the same slide on the text box while its text is at the top, as a phone's own sheets go (a finger that rested first is selecting text, and one on text scrolled down scrolls it), as × and Escape do; what was written stays as the draft until it is sent. Nothing on the sheet scrolls but the text box, and that only once the text outgrows it: a slide anywhere else, or on a text box whose text fits, is stopped, so the page does not bounce under the finger (`components/phone/useSheetScroll.ts`).

### The bottom sheet

Upright, the page is the terminal and the keys, edge to edge, and the bottom view is a sheet under them, rounded above, with a handle along its top (`components/phone/PhoneDivider.tsx`, rules in `domain/phoneSplit.ts`). Dragged down, the handle zooms the terminal, its status line with it, as one picture from the top-left corner as far as the sheet gives room. Dragged up from the terminal's own size, the sheet rises over the tab strip and the page, which keep their size (tmux is told nothing) and fade to dark under it; let go past a quarter of the way, or flicked, it reaches the top of the screen, below any safe-area inset so the handle stays in reach under a notch, and covers the strip, which takes no taps until the sheet is lowered. Anything less goes back down, and a drag down lowers it again by the same rule (`domain/sheetSwipe.ts`, the compose sheet's). The finger moves the sheet by `--phone-sheet-lift` and fades the strip and the page by `--phone-sheet-cover`, both on the app container; the release animates the rest of the way (`styles/phone.css`). The zoom and the raised sheet are the `phone` slice's `phoneZoom` and `phoneCollapsed`, kept per device in local storage (`infra/prefs.ts`), and a double tap moves the handle with the zoom it sets.

### The bottom view

The bottom view, the sheet's content (`components/phone/PhoneBottomView.tsx`): the views of the area `phone.bottom`, in its order, by default three (`core.phone.menu`, `core.phone.tree`, `core.phone.dock`) — the app menu as a list whose submenus are pages (`components/phone/PhoneMenu.tsx`), the tree, in front at first, and the side pane (the dock, `components/phone/PhoneDock.tsx`) — picked by a tab bar along its top or a sideways swipe (the bar also carries the link's round trip when it is slow, `components/LinkLatencyBadge.tsx`: a tap explains it in the snackbar; held sideways it is beside the menu's button), a slide like the one between tabs, settling by the tab slide's commit rule (`components/phone/bottomSlide.ts`). The layout hides and reorders them and adds a `list` panel, drawn as a sidebar draws it (`components/SidebarList.tsx`); a `pane` or `page` panel needs a pane of its own and is refused there. A view the layout takes away hands the sheet to the first one left. The dock is the desktop's pinned right-column terminal, the same `sidebar-right` window, created the same way on first use and sized to the view it is drawn in (`SET_PHONE_DOCK_SIZE` writes `@tmuxy-sidebar-cols`/`-rows`); upright it sits on the bottom view's grey, as the tree does, and held sideways on the window's, as the desktop's column does.

### Held sideways

Held sideways (`SET_PHONE_LAYOUT`'s `landscape`, read from the app body's keyboard-free size rather than `(orientation: landscape)`, which a keyboard on a portrait phone flips), the layout is flat, as a desktop's, under the same strip: the terminal in the middle with the cell cut from the app body's height, the screen's less the strip, so its 24 rows, the status line and the keys' one row of twelve along the bottom fit (`phoneLandscapeCell`; the row is `PHONE_LANDSCAPE_KEYS`, 26px keys under a hairline; an empty `phone.keys` reserves nothing, and the cell is cut again as soon as the layout changes), the tree on its left under the menu's button, which puts the app menu in the tree's place (`components/phone/PhoneLeftSide.tsx`), and the side pane on its right, started for the column and drawn as the desktop's (no header, the window's background); each column keeps at least `PHONE_SIDE_MIN`, the cell cut to the width when the height would leave less.

## Touch

What one finger does on the terminal is `components/terminal/usePaneTouch.ts` over the pure `components/phone/touchGesture.ts`: a tap focuses the pane, and an open keyboard follows it, while a tap on the pane that already has the keyboard puts the keyboard up or away, as the key row's ⌨ does (a double tap undoes its first tap's toggle); a double tap zooms the terminal in the browser to twice its size around the point tapped — the `phone` slice's `phoneZoom`, the sheet handle's zoom too, drawn as a `transform` on the picture (the pane container and the status line) inside a scrolling viewport, so tmux and the cell measurement see nothing, and a finger then pans it, a sideways slide begun at the end of the view it pulls toward still switching tabs (`slidesPastEdge`); a hold selects the word under the finger in copy mode (`COPY_MODE_WORD_SELECT`, kept as a `pendingWordSelection` until the row loads) and dragging on extends it, with Copy and Cancel over the pane (`components/terminal/TouchSelectionBar.tsx`); a mostly-sideways slide is the desktop's two-finger tab slide (`GESTURE_SWIPE`, the same `gestures` slice). The dock's pane is drawn by the phone too but is not the tab grid, so a slide on it switches nothing. Two fingers are the browser's: a second finger ends whatever the first began, and the pinch zooms the page (`touch-action: pinch-zoom` on the pane and the bottom view).

## Installed as an app

The page is installable as a standalone app (`public/manifest.webmanifest`, the icons beside it and the meta tags in `index.html`); installed, `standalone.css` keeps the phone layout clear of the status bar and home indicator, and held sideways of the notch: the root's top inset puts the tab strip under the status bar's band, never beneath it. A phone's browser tints its own bars from the page: `theme-color` follows the theme's window colour (`infra/themeManager.ts`), and in a browser the body and the phone's fixed root paint that colour opaque, which is what Safari reads (a translucent one read as white). Installed, the status bar sits above the page (`default`, not `black-translucent`: under a status bar drawn over the page iOS 26 blurs the top edge whatever covers it); the phone's fixed, painted root is the box at that edge, and an opaque band covers the home indicator (`standalone.css`); an app installed under the old status bar still gets its missing height back (`standaloneShortfall` in `components/phone/usePhoneViewport.ts`).

## The status line

The status line under the terminal is the desktop's — the hints at the left, the host beside the session at the right — in the same small type, 80% of the terminal's font at the phone's cell, on a row just tall enough for it, so the line written for 80 columns fits the screen's.

## The keyboard

A phone's keyboard covers the page rather than resizing it, so the app follows the visual viewport (`components/phone/usePhoneViewport.ts`): the bottom view gives way first (while the dock has the keyboard, the terminal folds away instead, the keys staying), then the terminal is cut short and scrolled to keep the cursor's row in view; the type never shrinks for a keyboard. A phone on a session shared with a desktop client shrinks that client's window to 80 × 24 too, as any smaller client does.
