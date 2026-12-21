# Keys a Program Receives

How a key pressed in tmuxy reaches the program in a pane, and extended keys. Part of [TMUX.md](TMUX.md).

## The path of a key

The browser or webview holds the keyboard. A chord goes to tmux as a key name through `send-keys` (`tmuxy-ui/src/machines/actors/keyboard/keyFormatting.ts`), and text goes as a literal. tmux then picks the bytes the pane's program reads, from the name and from what that program asked its terminal for.

Alt+Shift+letter keeps its Shift: it reaches tmux as `M-H`, a key apart from `M-h`, so a root or prefix binding on either runs (`keyboardActor.altShift.test.ts`). A Ctrl chord folds the case, see the last section.

Ctrl+Backspace and Ctrl+Escape depend on the program. tmux names them (`C-BSpace`, `C-Escape`) and sends them to a program that asked for extended keys (`CSI 127 ; 5 u` for Ctrl+Backspace), but its standard key mode has no byte for them, and `send-keys` would type the name as text. So each goes inside an `if-shell` on the pane's own `#{pane_key_mode}` (`tmuxy-ui/src/domain/keyModes.ts`): the key itself where the program asked for extended keys, else what xterm sends, Ctrl+H for Ctrl+Backspace and Escape for Ctrl+Escape. tmux older than 3.5 has no such format and always gets the second. `tmuxy-ui/src/machines/actors/keyboard/__tests__/formatTmuxKey.test.ts` checks every modifier with every named key against tmux's names and its standard key mode, and the E2E suite below holds the bytes.

## Keyboard layouts

A key after the prefix, or in a key table, is looked up as the character it types on the user's own layout (`bindingKeyOf`, same file), with tmux's names for the named keys. Shift is not read again for a single character: the browser has already applied it, and on many layouts Shift is how a digit or a plain mark is typed (the digit row of AZERTY, the `;` and `/` of QWERTZ). So `prefix 5` selects window 5 on a French keyboard, where the same keydown on a US one would be `%`. `tmuxy-ui/src/machines/actors/__tests__/keyboardActor.layouts.test.ts` holds a row per layout shape, and the E2E helpers send the character with Shift held, the keydown a US keyboard produces.

A Ctrl or Cmd chord is read by its place when the layout types no Latin letter there (`chordKey`, `tmuxy-ui/src/domain/appShortcuts.ts`, the rule the app's own shortcuts use). A Russian, Greek or Hebrew layout reports its own letter for Ctrl+C, and the chord goes on as `C-c`: it interrupts, Ctrl+B arms the prefix, Ctrl+V pastes and Ctrl+Shift+K opens the palette. A layout's own ASCII character stays the chord (AZERTY's Ctrl+A is `C-a`, German Ctrl+ö is `C-ö`), Caps Lock does not change a chord's letter, and a key typed with AltGr, or with Alt alone, stays the character it types. `keyboardActor.chordLayouts.test.ts`, beside the file above, holds a row per case.

On macOS, Option keys that produce a character on non-US layouts are typed as text rather than sent as `M-` chords (`isMacOptionText` in `keyFormatting.ts`, `keyboardActor.optionLayouts.test.ts`). Because Safari and WKWebView do not expose `navigator.keyboard.getLayoutMap()`, the heuristic compares the typed character against what a US layout produces at `event.code`. One caveat remains: on Spanish and Italian Mac layouts, `Option+BracketLeft` (`[`) and `Option+BracketRight` (`]`) yield the same characters a US layout puts on those keys, so they still travel as `M-[` and `M-]` (Option+Shift `{` and `}` type as text). Turning on `@tmuxy-option-as-meta` (View > Option as Meta, off by default) overrides this on macOS so Option sends `M-<key>` by physical key position for letters, digits, punctuation, Space and dead keys alike, while leaving Cmd+Option shortcuts untouched (`keyboardActor.optionAsMeta.test.ts`).

The tab jumps, Ctrl+1 to Ctrl+9 and Ctrl+0 ([TMUX.md](TMUX.md)), read the digit row by its place, as Ctrl+Alt+1 to 9 do, so they jump on AZERTY, whose row types `&é"'(` without Shift. A digit typed with Shift there, or on the numpad, jumps as typed.

## Extended keys

In the classic encoding several keys share their bytes: Shift+Enter and Ctrl+Enter read as Enter, Ctrl+I as Tab, Ctrl+M as Enter. The shipped defaults (`tmuxy-core/assets/tmuxy.defaults.conf`) turn the tmux server option `extended-keys` to `on`, and `extended-keys-format` to `csi-u` where tmux has it.

`on` means **only a program that asks gets them**, by writing the xterm request `CSI > 4 ; 1 m` or `CSI > 4 ; 2 m` to its terminal. Editors and coding agents do. A program that asks nothing, a shell for one, reads the same bytes as with the option off. `always` would send them to every program, and is not used.

What a pane reads on tmux 3.5 and later:

| Key | Asked nothing | Asked `CSI > 4 ; 2 m` |
| --- | --- | --- |
| Enter | CR | CR |
| Shift+Enter | CR | `CSI 13 ; 2 u` |
| Ctrl+Enter | CR | `CSI 13 ; 5 u` |
| Tab | TAB | TAB |
| Ctrl+I | TAB | `CSI 105 ; 5 u` |
| Ctrl+M | CR | `CSI 109 ; 5 u` |

With `CSI > 4 ; 1 m` tmux keeps the classic bytes for the keys that have them, so Ctrl+I stays TAB while Shift+Enter is still its own key.

## By tmux version

| | 3.2 to 3.4 | 3.5 and later |
| --- | --- | --- |
| Form sent | CSI u, the only one | CSI u, set by `extended-keys-format` (tmux's own default is xterm's `CSI 27 ; modifier ; code ~`) |
| Ctrl+I, Ctrl+M for a program that asked | TAB, CR: tmux folds them before encoding | their own keys |
| Shift+Enter for a program that asked nothing | the text `S-Enter`: tmux cannot encode the key, so `send-keys` types its name | CR |
| Ctrl+Enter for a program that asked nothing | nothing arrives | CR |
| `extended-keys off` | a program that asks still gets them: the request is only refused under `always` | the request is ignored |

The old versions' column is tmux's own behaviour, the same before and after the option was turned on. `tests/1-input-interaction-extended-keys.test.js` holds the bytes of both columns, on every tmux the nightly matrix runs and on 3.4 at every push.

## Turning it off, and when a change applies

The user's `tmuxy.conf` is sourced after the defaults, so `set -s extended-keys off` there turns it off, and `set -s extended-keys-format xterm` picks the other form (guard that one with `-q` on a tmux older than 3.5).

The defaults are sourced on every connect and reload, so a tmux server that was already running takes the options then, with no restart. tmux reads the option **when a program asks**: a program that asked while it was off (one left running from before an upgrade of tmuxy) stays on the classic keys until it asks again, usually by being restarted. Deleting an override from `tmuxy.conf` and reloading puts the default back.

No config is sourced on a server reached over SSH, and only the essentials on the user's own tmux server, so both keep their own setting.

A real terminal attached to the same server (`tmux attach`) is also asked for extended keys, when tmux knows that terminal supports them.

## What is not there

- **The Kitty keyboard protocol.** tmux does not implement it: `CSI > 1 u` is ignored and `CSI ? u` gets no reply. A program that speaks only that protocol sees a classic terminal.
- **Shift on a Ctrl+letter chord.** Ctrl+Shift+P reaches tmux as `C-p`, so it reads as Ctrl+P. Sending the Shift is not safe: for a program that asked nothing, tmux 3.2 to 3.4 type the text `C-S-p`. Which is why the app takes Ctrl+Shift+T, Ctrl+Shift+W and the rest for its own shortcuts on Linux ([DESKTOP.md](DESKTOP.md#app-shortcuts)): they never reach the pane.
