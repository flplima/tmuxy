# Wire field and backend request

Part of [tmuxy-feature](../SKILL.md). Protocol: `docs/DATA-FLOW.md`.

## New wire field

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `constants/tmux_formats.rs`, `control_mode/state/parsing.rs` | If tmux knows it, add a column to the table; escape commas | [enforced by `constants/tests.rs › every_list_row_has_one_field_per_column`] a format change also needs E2E: no unit test sees a field shift |
| 2 | `packages/tmuxy-core/src/state_types.rs` | The field on the struct | [memory only] |
| 3 | `packages/tmuxy-core/src/delta_types.rs`, `control_mode/state/delta_emit.rs` | The delta field, and send it when it changes, including back to empty | [enforced by `control_mode/state/tests_delta_fields.rs › every_pane_field_reaches_the_pane_delta`] |
| 4 | `host/protocol_fixtures/canonical.rs` | A non-default value; regenerate with `UPDATE_PROTOCOL_FIXTURES=1` | [enforced by `host/protocol_fixtures.rs › state_update_frames_match_their_fixtures`] |
| 5 | `domain/wire.ts` | The schema field; optional when an older server may omit it | [enforced by `domain/__tests__/wireFields.test.ts › each schema type has exactly its struct’s keys`] after `UPDATE_GENERATED=1` |
| 6 | `domain/deltaProtocol.ts`, `domain/client.ts` | Apply the delta, map into the client model | [enforced by `infra/transport/__tests__/protocolFixtures.test.ts › carries every pane and window field into the client model`] |
| 7 | `domain/store/types.ts`, `domain/store/snapshot.ts` | The store keeps it, and a change to it alone reaches the UI | [enforced by `domain/store/__tests__/paneFieldIdentity.test.ts › a change to ${key} alone reaches the UI`] panes only |
| 8 | `packages/tmuxy-wasm/src/lib.rs`, `packages/tmuxy-ui/src/test/wire.ts`, `packages/tmuxy-ui/src/test/model.ts` | The guest build and the test builders | [enforced by `bin/lint-gate`] types and clippy-wasm, where the type is required |
| 9 | `packages/tmuxy-ui/src/devices/` | Only if the e-ink or watch page shows it | [memory only] |
| 10 | a second client, reconnect, session switch | The first full state carries it, not only deltas | [memory only] |

## Backend request

A command in the client's `{cmd, args}` table. A mutation of tmux needs none: it is a `TmuxOp`. A read tmux can answer needs none either: `query_tmux`.

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `host/command/wire.rs` | A `ClientCommand` variant; optional arguments get serde defaults | [enforced by `host/protocol_fixtures/commands.rs › every_command_request_matches_its_fixture`] the variant numbering there does not compile without it |
| 2 | `host/command.rs` | Handle it once, for both transports; authorise by pane id, never a client-sent path; errors are `CommandError` kinds (`packages/tmuxy-core/src/command_error.rs`) | [memory only] for authorisation; the match is exhaustive |
| 3 | `host/protocol_fixtures/commands.rs` | A request and an answer; regenerate fixtures | [enforced by `host/protocol_fixtures/commands.rs › every_command_answer_matches_its_fixture`] |
| 4 | `domain/backendCalls.ts` | Argument and result schemas | [enforced by `infra/transport/__tests__/protocolFixtures.test.ts › sends every command the host decodes, under its name and with its arguments`] |
| 5 | `infra/transport/drivers/guest/GuestTmuxAdapter.ts` | Answer it in the browser guest, or let it be unavailable on purpose | [memory only] |
| 6 | `packages/tmuxy-server/src/sse/commands.rs`, `packages/tmuxy-tauri-app/src/commands.rs` | Usually untouched: both call `host::handle`. A new host capability goes through `host/host_ctx.rs` | [memory only] |
| 7 | `packages/tmuxy-server/src/request_guard.rs`, `docs/SECURITY-NETWORK.md`, `docs/TELEMETRY.md` | A new route, listener or outbound connection | [memory only] |
| 8 | `host/event.rs` | A new push event instead of an answer: fixture it and decode it (`infra/transport/hostEvents.ts`) | [enforced by `bin/ci/mirrors.json`] an event missing from the fixtures |
| 9 | `machines/actors/` | Call it from an actor, with failure handled and the answer dropped if the pane or session changed meanwhile | [memory only] |
