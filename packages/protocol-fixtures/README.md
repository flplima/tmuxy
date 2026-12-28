# Protocol fixtures

Canonical examples of every shape that crosses the Rust ↔ TypeScript boundary,
serialized by the Rust types themselves and decoded by the TypeScript decoders.

There is no code generator between the two halves: the Effect schemas in
`packages/tmuxy-ui/src/domain/wire.ts` and the merge logic in
`packages/tmuxy-ui/src/domain/deltaProtocol.ts` mirror the Rust types by hand.
When the two drift, neither suite notices — the `history_size` field was on the
wire and absent from the decoder for exactly that reason. These files are the
shared artefact that makes the drift visible.

| File                            | Shape                                                                                                                                                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_initial_state.json`        | The 200 body of `POST /commands` for `get_initial_state` — the `{ result }` envelope around a full state                                                                                                          |
| `event_state_update_full.json`  | The `state-update` event carrying a full snapshot                                                                                                                                                                 |
| `event_state_update_delta.json` | The `state-update` event carrying a delta, including pane/window removals and sparse content                                                                                                                      |
| `events.json`                   | Every other event, one per `HostEvent` variant: `{ event, data }`, the SSE frame and the Tauri event's payload                                                                                                    |
| `command_requests.json`         | One request per client command, `{ cmd, args }` with every optional argument given, as both hosts receive it                                                                                                      |
| `command_results.json`          | Every answer of every client command, by its wire name, as both hosts answer it                                                                                                                                   |
| `command_errors.json`           | The error bodies a client has to render: `{ error, kind }`, one of each kind                                                                                                                                      |
| `cell_rows.json`                | Rows of text whose cells are not one UTF-16 unit and one column each (CJK, emoji, a flag, combining marks), as the server sends them; read by the UI's copy, search and word tests through `src/test/cellRows.ts` |
| `wrap_rows.json`                | Rows at 20 columns: a rule as wide as the pane, the line after it, a path that wrapped; each full row's last cell says whether it did (`w`), read by the UI's copy tests                                          |
| `key_names.json`                | Arguments `send-keys` reads as a key (`keys`) and as text (`text`), hand-written; `names_a_key` (`tmuxy-core/src/permissions/keys.rs`) and the overlay's `namesAKey` (`tmuxy-ui/src/domain/paneAsk.ts`) are each tested against it |

Each state and delta populates **every** field, so nothing is skipped by
`skip_serializing_if` and hidden from the decoder.

## Who reads them

- **Rust** (`packages/tmuxy-core/src/host/protocol_fixtures.rs`) asserts
  the committed file is byte-for-byte what the live types emit today. A Rust
  field renamed, added or removed turns `cargo test` red.
- **TypeScript** (`packages/tmuxy-ui/src/infra/transport/__tests__/protocolFixtures.test.ts`)
  decodes the same files through the Effect schemas and `deltaProtocol`, and
  asserts no key in a fixture is dropped on the way through. Every event is
  read through the one table both adapters listen with (`hostEvents.ts`), so
  an event no client listens for turns `vitest` red too, as does a field the
  Rust side sends and the schema does not model. Every request and answer is
  read through the client's one command table (`domain/backendCalls.ts`): a
  command or an argument one side has and the other lacks fails there.

## Regenerating

```sh
UPDATE_PROTOCOL_FIXTURES=1 cargo test -p tmuxy-core protocol_fixtures
```

Review the diff: a change here is a wire-format change, and the TypeScript side
has to be updated in the same commit.

The `.json` files are **generated**: they are written by `serde_json`'s
pretty-printer and compared byte for byte. Do not run a formatter over them —
reflowing so much as an empty array turns the Rust test red. Only the
regeneration command above should ever change them.
