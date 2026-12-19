# Selection and clipboard

How the pointer selects terminal text and how a selection reaches the clipboard. It is a companion
to [COPY-MODE.md](COPY-MODE.md), which covers the two views (the scroll view and copy mode), the
scrollback loader and the key routing this builds on.

## Mouse

**In copy mode**, `usePaneMouse` drives the client selection:

- **Drag** — starts a char selection at the drag origin and extends it as the cursor moves
  (`COPY_MODE_SELECTION_START` / `COPY_MODE_CURSOR_MOVE`). Auto-scrolls when dragging past an edge.
- **Double-click** — selects the word under the cursor (`COPY_MODE_WORD_SELECT`).
- **Triple-click** — selects the whole logical line (`COPY_MODE_LINE_SELECT`), expanded across wrapped rows.
- **Release** of a drag copies the selection to the clipboard and leaves copy mode
  (`COPY_MODE_MOUSE_COPY`), as tmux's `MouseDragEnd1Pane → copy-pipe-and-cancel` does — the default
  config binds exactly that, so a native tmux client behaves the same. tmux leaves its mode at once;
  the client's view stays for the copy blink and then closes (`COPY_MODE_COPIED_EXIT`).

**Everywhere else** the hook deliberately does nothing on those gestures and prevents no default, so
the browser selects — which also means double-click word boundaries come from the engine rather than
a cell heuristic. Right-click reads that selection (`infra/dom/nativeSelection.ts`) and opens the
selection's menu over it; with nothing selected it opens the pane's own menu instead, the one its
header opens (`PaneContextMenu`). A right-click does not move browser focus to the hidden keyboard
input, which would collapse the selection it is about to read. While the menu is up
the selection is pinned (`SelectionContextMenu`): the menu takes focus on open and each item on
hover, and WebKit collapses the document selection whenever focus moves — so whatever collapses it,
it is put back until the menu closes.

A browser selection lives in DOM nodes, so the scroll view keeps them: `ScrollbackTerminal` mounts
each row as its own absolutely positioned node, repaints a row only when its content changes (never
because the window moved), and keeps every row a selection spans mounted while it lasts — so the
selection survives scrolling, in either direction and all the way to the bottom, and reads back
whole, since selection text is document order.

**Wheel / touch** scroll the native container while a view is open, a whole row at a time
(`takeWholeRows` / `scrollByRows` in `components/terminal/scrollUtils.ts`) — the sub-row part of a trackpad delta is
carried into the next event rather than painted, so the container always rests on a row boundary and
the top row is never half drawn. That matches the rest of the pane: copy mode moves a cursor that
lives on a row, and a full-screen application is sent rows. `onScroll` reports the new top row
via `COPY_MODE_SCROLL`. Mouse-tracking applications (`mouse_any_flag`, e.g. nvim/htop) receive
SGR mouse reports instead ([MOUSE.md](MOUSE.md)).

A **swipe that opens a view** outlives the DOM it started on, so two rules hold: the live screen
stays mounted (hidden) behind an open view rather than being replaced, because a touch is dispatched
to the node it started on for its whole life and a node out of the document passes it to no listener;
and `ENTER_SCROLL_MODE` on an already-open view scrolls it further instead of rebuilding it at the
bottom, because each further move still asks to open one until React has re-rendered.

## One pane at a time

A selection made with the mouse stays in the pane it started in, as in a terminal with split panes.
The browser's selection runs in document order, and every pane's grid is selectable, so on its own a
drag past a pane's edge would carry on into the neighbour (or the pane before it, dragging the other
way), highlight what lies between and copy it.
`components/terminal/selectionContainment.ts` holds it: from the press on a grid until the release,
that grid is marked the origin and the document `data-selecting`, which turns every other grid's
`user-select` off (`styles/terminal.css`); and whenever the pointer is outside the origin, or the
selection's moving end has left it, that end is put back in the origin's row under the pointer clamped to the origin's shown rectangle
(the grid within its pane, since a scroll view's grid is taller than the pane): at the caret there,
or at the row's nearer end where the point hits no text of the row, as at the pane's edge, which
the resize divider overlaps. A drag out to the
side ends the row; out of the top or bottom reaches the first or last row on screen, over a split
below, a float, the tab bar, the status line or the window's edge alike. The clamp runs on every
`selectionchange`, once a frame while the pointer moves (a pointer that leaves the pane at once
leaves the browser's selection collapsed, which fires no `selectionchange`), and once more in the
`pointerup` capture phase: before the keyboard's focus hand-off, which collapses a selection it
finds empty, and before copy on select reads it. A Shift+click extends from the grid the selection is already in. Drags that start
anywhere else (an input, a dialog, the preview widget, a divider, a tab) are left alone.

A float's text is selected the same way (`components/FloatPane.tsx`): its grid is selectable unless
its program tracks the mouse, a drag that leaves the float stops at the float's edge and never
reaches the pane behind it, and its screen is held still while a selection is on it. The click that
ends a drag there does not hand the keyboard to the hidden input, which would collapse the selection.

Copy mode needs none of this: its selection is cells the client paints in its own pane, and the
pointer's moves are read only while over that pane (auto-scrolling when it leaves above or below).

## Clipboard

**Copy on select**: the mouse release that ends a browser selection over terminal text (a drag, a
double or triple click, on the live screen or in the scroll view) puts the text on the clipboard at
once. The selection stays on screen, and the screen holds still under
it. The next key — `Ctrl+C`, `Cmd+C`, a letter — clears the selection and is processed as typed:
`Ctrl+C` interrupts the shell, a letter goes to the pane, `Cmd+C` copies the same text once more
before the highlight goes. A modifier on its own leaves it. A release over text already copied
copies nothing until the selection has gone.

**These copies say how many characters went**, in an info notice: copy on select,
`y`/`Enter` and `Ctrl/Cmd-C` in copy mode, the copy key on the scroll view's select-all, a drag
released in copy mode, the phone's **Copy** and the selection menu's **Copy**. One helper does all
of them, `copyAndSay` (`infra/clipboard.ts`): the copy command, filled from its own `copy` event
while the key, release or tap is fresh, else the clipboard API; the notice comes once a write took,
and a refused one says it could not copy and why. The browser's own copy (`Cmd+C`, Edit menu) says
the same, in `imeAndClipboard.ts`.

Selected text is extracted client-side (`extractSelectedText`, which joins the rows tmux
soft-wrapped into logical lines, by the mark on each full row's last cell). A copy by key or menu
blinks the copied text in place (`infra/dom/copyFlash.ts`); copy on select does not. Copy mode
paints its own selection, so its copy sets `copiedAt` on the view, the scrollback marks itself
`data-copied`, and the view closes when the blink is over. A browser
selection is covered by fixed boxes laid over its rectangles instead, on `Cmd+C` and on the
right-click **Copy**. With animations off the highlight holds steady for the same time. The
selection menu's other item, **Send keys**, types the selection into the pane; either closes the
view.
