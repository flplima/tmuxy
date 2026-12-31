# Frontend State: Predictions, Input and Rendering

Optimistic updates, keystroke routing, user-facing errors and React integration. Part of [STATE-MANAGEMENT.md](STATE-MANAGEMENT.md).

### Optimistic Updates — TmuxClientModel

Optimistic state lives outside XState in a dedicated client model: `tmuxy-ui/src/domain/store/`. The model splits server-confirmed state from in-flight predictions and replays predictions on top.

| Concept            | Lives in                    | Purpose                                                                 |
| ------------------ | --------------------------- | ----------------------------------------------------------------------- |
| `committed`        | `TmuxClientModel.committed` | Last server-confirmed snapshot (panes, windows, active\*).              |
| `ops`              | `TmuxClientModel.ops`       | Ordered log of in-flight optimistic operations.                         |
| `derived`          | `TmuxClientModel.derived`   | `committed` with every `ops[i].patch` replayed in order. UI reads this. |
| `paneKeyOverrides` | `TmuxClientModel`           | Maps real pane IDs to placeholder IDs so React keys stay stable.        |

A `TmuxOp` is a typed value, not a parsed command string. The store knows how to:

1. **Predict** — `ops.ts`'s `predict(op, snapshot, ctx) → Patch | null` produces the patch applied on top of `committed`. The predict context is the store's own: the MRU pane activation order (Navigate's tiebreak, where a kill lands) from the snapshots it commits, and the host's default shell from its greeting (`SET_DEFAULT_SHELL`).
2. **Dispatch** — `TmuxStore.dispatch(op)` runs predict → applies the patch → marks the op `in-flight` → sends the command through the adapter → rolls the patch back if the send fails. Once the adapter acks, the op moves to `awaiting-confirm`.
3. **Reconcile** — `TmuxStore.reconcile(serverState)` advances `committed`, runs each pending op's reconciler, drops matched/stale ones, recomputes `derived`.

Stale sweeping is status-aware: only an op the adapter was never asked to send (`pending`) is swept quickly (`OP_STALE_TIMEOUT_MS`) — its command may be a phantom with nothing coming. An op whose adapter call is still running (`in-flight`) is exempt from the quick sweep: the ack alone can outlast it on a slow transport (v86 serial, loaded server), the call is guaranteed to settle either way, and sweeping earlier blinks the optimistic UI away exactly when the backend is slowest. Both `in-flight` and acked (`awaiting-confirm`) ops fall to the longer `OP_ACKED_STALE_TIMEOUT_MS` backstop (the confirming delta may arrive slowly — e.g. a new window's type tag on a later list-windows sync). Rollbacks of structural ops surface in the snackbar via `TMUX_ERROR`; focus-op rollbacks stay console-only.

Predicted ops today: Split, NewWindow, SelectPane, Navigate (the pane tmux itself would pick, around the window at an edge, with the MRU tiebreak; `domain/store/navigate.ts`), Swap, SelectWindow, KillPane (removal + aligned-neighbor expansion + MRU refocus; not in a stack, which tmuxy-core folds again at its new height), KillWindow, RenameWindow, a sidebar's `@tmuxy-sidebar-hidden` write (SetWindowTag; it lingers like a focus op, so the late echo of the client's own previous dock or shut never re-toggles the column), and ZoomToggle (zoom-in only — the pre-zoom slot is unknown client-side, so unzoom waits for the server). Deliberately NOT predicted: break-pane, layout cycling, and plain resizes (server-side layout math), plus keystrokes (see NON-GOALS.md). While ops are pending the store also re-reconciles on a timer, so age-based verdicts fire even when the control stream is idle.

Focus ops (SelectPane / Navigate) additionally **linger** after confirmation (`CONFIRM_LINGER_MS`): snapshots computed before the focus change can arrive after it, and dropping the op's pin on first confirmation would flap the highlight. The server counts every focus move (`focus_rev`), and each op that moves the focus notes the count at which its own move is made (`focusSettlesAt`): a state at that count or past it that names the pane just left is a newer move, made elsewhere, and is followed at once, as is one past it that names any other pane; one below it is older, and the pin holds. An op known to move nothing, a key with no pane that way or a click on the pane in focus, is left out of the count and leaves the pins alone. A confirmed-then-superseded focus (the server reports a third pane, its count not past the op's own, after `FOCUS_SUPERSEDE_GRACE_MS`) yields to the server immediately. A swap yields without a grace: once its command is acked, a state with both panes off the boxes they were predicted from, and not on the traded ones, is tmux's answer (the swap unzoomed the tab, another client resized it) and is drawn in place of the trade, while a state from before the swap keeps it. A reconciler is given the snapshot as the ops ahead of its own leave it, so the later swaps of a chain are not read as contradicted. Placeholder ids (`__placeholder_*`) are client-only: the keyboardActor never targets them (it falls back to no pane target while a placeholder is active — commands queue FIFO, so by execution time tmux's own active pane is the pane the placeholder stands for).

The XState `appMachine` is a thin bridge: `DISPATCH_OP` (an op) and `SEND_TMUX_COMMAND` (a string, parsed into its op) go through `routeOp` (`machines/app/dispatch.ts`) to `tmuxStoreActor` (`STORE_DISPATCH`) → `store.dispatch`; `TMUX_STATE_UPDATE` routes to `tmuxStoreActor` → `store.reconcile`. Every model change fires a `TMUX_MODEL_UPDATE` event back to the parent, where context.panes/windows/activePaneId are mirrored from `model.derived`. The store owns the split-anti-flicker, position-tolerance and stale-timeout rules as pure reducers in `domain/store/model.ts`.

### Keystroke-routing contract

Anything that changes the user's perceived "focused pane" MUST keep three pieces of state in lockstep, or keystrokes will land in the wrong pane during the brief window before tmux confirms the change:

| State                            | Owner                                  | Why it matters                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `context.activePaneId`           | appMachine                             | Drives the UI focus indicator (PaneHeader tab highlight, pane border, etc.).                                                                                                                                                                                                                                                                                 |
| `keyboardOwner` + `activePaneId` | keyboardActor, through its key context | Resolved as the `-t` target for every `send-keys`, paste, and IME-commit command (`selectKeyTarget` in `machines/selectors/keyboard.ts`): the float or dock holding the keyboard wins, then the active pane, then the session name; a placeholder id at either step falls through to the session. The hidden keyboard input is re-aimed whenever it changes. |
| Server-side active pane          | tmux                                   | Used by any prefix/root binding that omits `-t` (e.g., `split-window`).                                                                                                                                                                                                                                                                                      |

Rules an action that flips focus must follow:

1. **Set `activePaneId` in context** — or let the store's prediction set it. The keyboard actor holds no copy: it reads the machine through one view of one selector (`selectKeyContext`, through `machines/contextView.ts`), so the next keypress already targets the new pane.
2. **Move the keyboard with `TAKE_KEYBOARD` / `RELEASE_KEYBOARD`** — the `keyboard` slice owns `keyboardOwner`; exactly one surface holds it, so taking it releases the others.
3. **Don't trust tmux's active pane** — for the third case, prefix and root bindings are auto-pinned at dispatch time: keyboardActor prepends `select-pane -t <activePaneId> \;` to every binding command. New code should not bypass this.

Reference implementations: `SELECT_TAB` (top tab clicks, `machines/app/actions/layout.ts`) and `SELECT_PANE` (any pane picked — its body, header tab or tree row — `layout_selectPane` in `machines/app/actions/layout.ts`, which decides between a group switch, a tab switch first and a plain select). Pane-group prev/next, tab next/prev/last, and Ctrl+1..9 all route through these (`machines/app/dispatch.ts`), and the store predicts each op they dispatch.

### Errors and messages the user sees

There is one surface for errors: the snackbar (`components/Snackbar.tsx`),
stacked in the top-right corner of the app chrome, each entry with a close
button and an expiry. It renders the `notifications` field, owned by the
`notifications` slice; anything that has an error for the user
raises `NOTIFY { text }` — the connected-state `TMUX_ERROR` handler (backend
errors, rejected commands, optimistic rollbacks), a refused clipboard write,
a menu action that cannot run on this transport. The same text arriving while
still on screen refreshes the entry rather than stacking a duplicate. A
`sticky` entry reports work still under way (a slow screenshot upload): it has
no expiry, and its sender takes it down with `WITHDRAW_NOTIFICATION { text }`.

tmux's own messages share the corner. A `display-message` aimed at the
control client reaches it as a `%message` notification (tmux 3.4+; older tmux
sends nothing, so a failed plugin action also writes the session's
`@tmuxy-notice`, which the monitor subscribes to). The parser strips its control characters and caps its length,
the monitor hands it straight to the emitter (`show_message`, never through
the aggregator), and it goes out as `tmux-message` on SSE and on the desktop
event channel. The tmux actor raises `NOTIFY { text, kind: 'info' }`: the same
card in a neutral border, a `status` rather than an `alert`. Because the client
no longer intercepts `display-message`, tmux expands its formats
(`display-message '#{pane_current_path}'` shows the path). With a second client
attached, tmux sends the message to the most recently active one.

The status line (`statusMessage`, commandUi) is for the client's own status —
"Copied …" — never errors. While the app is still connecting, the connection
overlay shows the transient `error` instead, so the same message is not shown
twice.

### React Integration

Components consume the machine via hooks defined in `tmuxy-ui/src/machines/appHooks.ts`:

- `useAppSelector(selector)` — Subscribe to derived state
- `useAppSend()` — Get event sender function
- `useAppState(stateValue)` — Check current machine state
- `usePane(paneId)` — Get a single pane by ID
- `usePaneGroup(paneId)` — Get group info for a pane
- `useIsDragging()`, `useIsResizing()` — Operation state checks

Selectors are defined in `tmuxy-ui/src/machines/selectors/` (`layout.ts`, `panesAndSidebars.ts`, `ui.ts`) and include: `selectPreviewPanes` (with resize preview), `selectVisiblePanes`, `selectVisibleWindows`, `selectGridDimensions`, `selectCharSize`, `selectPaneById`, `selectPaneGroupForPane`, etc.

### Pane enter/leave animations (component-local)

Split and kill morphs are deliberately **not** machine state — the lifecycle lives entirely in `tmuxy-ui/src/components/PaneLayout.tsx` as refs plus a tick reducer. Each render is diffed against a snapshot of the previous render, keyed by the pane's effective React key (`paneKeyOverrides` honored, so the optimistic placeholder→real-id swap never re-triggers an animation):

- **Enter** (split): a newly visible key mounts at its final geometry, is FLIP-rewound before paint to a box of no width (or height) on the split side's edge of the sibling that shrank for it, where that sibling is drawn if it is still morphing, then opens into place on `--transition-pane-enter` while fading in over `--transition-pane-fade-in`, the first half of it (`pane-entering`).
- **Leave** (kill): the closed pane's node goes away in the same commit that drops it from the model, and a still copy of its last frame takes its place (`tmuxy-ui/src/components/paneLeave.ts`, `pane-leaving`): plain DOM cloned before React removes the pane, with no terminal, no listeners and no pane id, its chrome and cursor held as they were drawn (a clone keeps no hover and starts a blink over), which folds to its outer edge (away from the panes taking its room) and fades on `--transition-pane-leave`, then is removed. The survivors grow into the freed space on the same clock (`pane-shifting` under `pane-layout-leaving`). A new layout before the copy is gone, or the pane coming back (a kill rolled back), drops the copy at once, except a stack's same panes laid out again (folded again at its new height), which keep it and its clock and turn its fold away from where the panes taking its room came from; under reduced motion it only fades, where it is.
- **Shift**: pre-existing panes whose geometry changed alongside an enter/leave animate on the same clock (`pane-shifting`) so converging edges track.
- **Refold** (`tmuxy-ui/src/components/paneRefold.ts`): the focus moving in a layout with cards, where one pane opens from its card and another folds into one. The boxes land at once (`pane-layout-refolding`), so no terminal is drawn squeezed; the panes then slide whole (`--transition-pane-refold`), as a deck that turns. While it turns every pane is a whole card, opaque and as tall as the open one, and nothing fades to take its place: what is seen of a pane is what the ones in front leave. The pane that folds, a still copy, slides off the far edge of the open place, in front of them all. The one that opens comes from the back to the front, from its card's place, width and strength to its own, passing each card where the two are at one place (`depthsOf`); the card of the pane that slid off is right behind it. Where the pane that opens had the card nearest the open place, the same runs back: it slides in from that edge, and the copy of the one that folds goes to the back. At rest a card is cut to what shows of it (`shown` in `domain/paneLook.ts`), since panes let what is under them through. A layout may give a card's pane less than the open one's height: it is held as tall until the turn is over, and the pane that opens until tmux makes it so, its text fading in (`--transition-pane-refold-fade`). The cursor is drawn once the pane is in place. A second move takes over from the first; a split, a close, a zoom, a drag or another tab ends it. Under reduced motion only the text's fade runs.
- **Whole cards**: a pane that enters or leaves where cards lie behind one another (`pane-layout-whole-cards` in `PaneLayout.tsx`) does so as one of them: no card is cut, every pane is opaque, and the one that comes or goes is in front of them all, never faded, until it is in place or gone.
- **Pane groups** (`tmuxy-ui/src/components/paneGroupMotion.ts`): a group's member a switch brings into view fades in where it is (`pane-group-switch-in`), over a still copy of the member it takes the place of (`pane-group-switch-out`, the copy a close makes), gone when the fade ends, so the slot is never see-through. A Shift drag leaves its intent behind when it is released over its target, with the box of the tab it was about, measured from the DOM: a pane joined that way is drawn a moment longer after tmux parks it, folding from its own box into its new tab while it fades (`pane-group-joining`), and a member taken out is an enter whose from-box is its tab (`pane-group-leaving`, fading in on a shorter clock). The others shift on the pane clock, as for an enter or a leave.

The from/to geometry is inferred generically from previous-render pixel boxes (`tmuxy-ui/src/components/paneTransitions.ts`), so splits/kills initiated from the CLI or another client animate identically to optimistic local ones. The lifecycle classes intentionally out-specify the `enableAnimations`/`suppressLayoutTransition` container gates in CSS; detection is skipped on initial load, window switches, and during drag/resize.

---
