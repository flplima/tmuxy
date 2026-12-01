---
name: tmuxy-feature
description: Recipes for adding a feature to this repo (CLI verb, menu item or key binding, config option or @tmuxy tag, wire field, backend request, widget, terminal protocol), the tmux argument rules, the pre-merge matrix and the docs to update. Read before starting any ✨ change, and before pushing one.
---

# tmuxy-feature

For work on the tmuxy repo itself. (Driving a running tmuxy is the `tmuxy` skill.)

## Steps

1. Pick every kind your feature is; most features are two or three. Read each recipe.
2. Read [references/tmux-arguments.md](references/tmux-arguments.md) if anything builds a tmux command.
3. Follow the recipe in order. Do the `[memory only]` rows with extra care: nothing in CI will catch a skipped one.
4. Walk [references/pre-merge.md](references/pre-merge.md): the matrix, then the docs.
5. Run the checks for what you changed (`AGENTS.md` § Before pushing), at least `npm run check:fast`.

## Recipes

| Kind | You are adding | Recipe |
| --- | --- | --- |
| CLI verb | `tmuxy <noun> <verb>` or a flag | [references/cli-and-config.md](references/cli-and-config.md#cli-verb) |
| Config option or tag | an `@tmuxy-*` option | [references/cli-and-config.md](references/cli-and-config.md#config-option-or-tmuxy-tag) |
| Wire field | data the server sends in state | [references/wire-and-backend.md](references/wire-and-backend.md#new-wire-field) |
| Backend request | a command the client sends the host | [references/wire-and-backend.md](references/wire-and-backend.md#backend-request) |
| Menu item or key | a menu row, a binding, a client key, a new op | [references/ui.md](references/ui.md#menu-item-or-key-binding) |
| Widget | a pane drawn by a component | [references/ui.md](references/ui.md#widget) |
| Terminal protocol | an escape sequence a program prints | [references/terminal-protocol.md](references/terminal-protocol.md) |

## Reading a recipe

| Marker | Means |
| --- | --- |
| `[enforced by …]` | A check goes red when the step is skipped or done wrong. The first name in backticks is the check: a script, a config, or `file › test title` |
| `[memory only]` | Nothing fails. Review your diff against the row |

A marker covers what its check reads and no more: read the note beside it. `bin/ci/skill-recipes.mjs` (policy step) fails when a row of a table with a `Check` column does not start with a marker, or a marker names a file or test that is gone. A step found unguarded is a good place for a new check; change its marker when you add one.

Paths in the recipes are short where unambiguous: `domain/…`, `machines/…`, `components/…` are under `packages/tmuxy-ui/src/`; `host/…`, `control_mode/…`, `constants/…` under `packages/tmuxy-core/src/`.

## Before any recipe

| Rule | Where it is written |
| --- | --- |
| Client commands go over control mode; never a subprocess or shell path | `AGENTS.md` § Tmux Control Mode, `docs/TMUX.md` |
| UI builds a `TmuxOp`, never a command string | `packages/tmuxy-ui/src/domain/commands.ts` |
| The plugin API only grows | `docs/PLUGIN-API.md` |
| Check the feature is not ruled out | `docs/NON-GOALS.md` |
| Find the files for a concern | `docs/ARCHITECTURE-INDEX.md` |
| Tests: what the user sees, real user paths, one feature one test | `docs/TESTS.md` |
| Files stay under 20,000 bytes: split before you grow one | `bin/ci/file-token-limit.mjs` |
