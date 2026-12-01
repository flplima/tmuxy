# Menu item, key binding and widget

Part of [tmuxy-feature](../SKILL.md). Layers and CSS rules: `packages/tmuxy-ui/README.md`.

## Menu item or key binding

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `domain/commands.ts` | New intent: a `TmuxOp` and its `toTmuxCommand` case | [enforced by `domain/commands.ts`] types: the match is exhaustive |
| 2 | `domain/opTraits.ts` | Predicts, animates, moves focus | [enforced by `domain/opTraits.ts`] types want a row per op |
| 3 | `domain/__tests__/freeText.test.ts` | A row; each text field says where tmux finds it | [enforced by `domain/__tests__/freeText.test.ts › … tmux reads every command it sends, and its text comes back`] |
| 4 | `domain/__tests__/commands.test.ts` | The exact command string | [memory only] |
| 5 | `domain/store/ops.ts`, `domain/store/parseCommand.ts` | A prediction if it changes layout or focus; the classifier matches a binding's expanded form, not the alias | [memory only] |
| 6 | `components/menus/specs/` (`actions.ts` and the surface's file) | The item with an `id`; an app verb goes in `MENU_COMMANDS` with the binding its hint names. The palette and native menus read the same spec | [enforced by `bin/ci/features-catalog.mjs`] the id needs a catalog row; placement is memory |
| 7 | `packages/tmuxy-core/assets/tmuxy.defaults.conf` | A tmux binding; check tmux 3.2a and 3.8 defaults do not own the key | [enforced by `packages/tmuxy-core/tests/generated_constants.rs › the_guest_key_bindings_are_the_shipped_confs`] regenerate the guests' copy |
| 8 | `domain/keyTables.ts`, `domain/keyLabels.ts`, `machines/actors/keyboard/` | A key the app answers itself; it yields to a user's binding, and macOS and elsewhere may differ | [enforced by `packages/tmuxy-core/tests/conf_templates.rs › the_client_keys_that_yield_are_unbound_after_the_defaults`] yielding keys only |
| 9 | `components/phone/`, `components/menus/specs/` | Reachable by finger: no hover, no right-click, no modifier needed | [memory only] |
| 10 | `docs/FEATURES*.md`, `docs/TMUX-CONFIG.md`, `docs/wiki/Keybindings.md` | Rows for the item and the keys | [enforced by `bin/ci/features-catalog.mjs`] menu ids and default bindings; `app …` keys and the wiki are memory |
| 11 | a story or E2E suite | Open the menu or press the key as the user does; assert what is on screen | [memory only] |

## Widget

A tree widget and the preview widget are the two shapes to copy. Read `docs/ARCHITECTURE-WIDGETS.md` first.

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `packages/tmuxy-cli/bin/tmuxy/tmuxy-widget-<name>` (see `tmuxy-widget-preview`) | Tag the pane out of band, print the marker, stay alive, clean up on exit; payload paths go in pane options | [memory only] |
| 2 | `packages/tmuxy-cli/bin/tmuxy/cli-commands.sh`, `tmuxy-cli` usage | The `tmuxy widget <name>` verb: also the [CLI recipe](cli-and-config.md#cli-verb) | [enforced by `bin/ci/mirrors.json`] verb and `--help` |
| 3 | `components/widgets/<name>/` | Component, `definition.ts` (icon, title, menu items), its own CSS | [memory only] |
| 4 | `components/widgets/builtins.ts` | Register it; no shared component learns its name | [memory only] |
| 5 | `bin/ci/features-catalog.mjs` | Add your definition to `MENU_SOURCES`, or its menu ids go uncatalogued | [memory only] |
| 6 | `machines/app/` | State that outlives a render lives in the machine | [memory only] |
| 7 | `host/command.rs`, `docs/SECURITY-WIDGETS.md` | Anything it reads from the host is authorised by the pane: [backend request](wire-and-backend.md#backend-request) | [memory only] |
| 8 | CSS | Text in the pane's terminal font and size, loading state included; images, tables and long lines fit the pane on a phone | [memory only] |
| 9 | keyboard and mouse | Ctrl+C ends it; the prefix and pane keys still work; plain typing does not leak to a shell; dragging a divider is not captured | [memory only] |
| 10 | stories and `tests/` | A story, and an E2E that starts it from the shell | [enforced by `bin/ci/e2e-plan.test.mjs › every E2E file runs on exactly one entry, besides the other-tmux rerun`] a new file needs an entry in `tests/e2e-suites.json` |
| 11 | `docs/ARCHITECTURE-WIDGETS.md`, `docs/FEATURES-TABS.md`, `docs/TMUX-TAGS.md`, `docs/ARCHITECTURE-INDEX.md` | The widget table row, the catalog row, new tags, the index row | [enforced by `bin/ci/features-catalog.mjs`] the CLI verb's row only |
