# Testing

How tmuxy is tested today, where a new test belongs, and the rules every test follows. The first half is the map (layers, CI, gaps); the second half is the guidelines per layer.

See [TESTS-LAYERS.md](TESTS-LAYERS.md) for these sections: The Test Layers; Which Layer Does a New Test Go In?; Tiers: per commit, nightly, and before a release; UI Unit Tests; Rust Tests; CLI Tests.

## Core Principle: Test What the User Sees

A test passes when a real user would say "this works." A test that checks internal state while the feature is visually broken is worse than no test — it creates false confidence.

Every assertion must answer: **"If this assertion passes but everything else about the feature is wrong, would a user still consider it working?"** If the answer is no, the assertion is testing an implementation detail, not the feature.

## The DOM Trap

The most common failure mode in UI testing is asserting against the DOM instead of what the user perceives. The DOM and the rendered output can disagree in many ways:

- An element exists but is **clipped** by `overflow: hidden` on a parent
- An element has the correct text but is **off-screen** or **zero-sized**
- A CSS property has the right value in `getComputedStyle` but a parent's style **overrides it visually** (opacity, visibility, display, z-index)
- Content is in the DOM but **behind another element** (z-index, overlapping absolutes)
- An element is **positioned outside its container** due to double-positioning bugs

**Rules:**

1. After checking that an element exists, always verify it is **visually present**: bounding rect has non-zero width/height, it is within the viewport, and it is not obscured.
2. Never trust `textContent` alone. If the test claims "output is visible," verify the element containing that text has a visible bounding rect.
3. Never trust `getComputedStyle` alone. A green border on an element clipped to 0px height is not a green border.
4. When testing content rendering (e.g., "type a command and see output"), verify the content container has **visible dimensions** and the text is within the visible region.

## The Loopback Trap

Every suite runs with the browser, the server and tmux on one machine, where a round trip takes about a millisecond. Three costs are invisible there, and each one has shipped:

- **Round trips in a row.** A request that waits for the answer to the one before costs nothing on loopback and a full round trip each on a real link. Typing over a 170 ms link fell seconds behind because every keystroke's `POST` waited for the previous one.
- **Requests per action.** One wheel notch sent five requests and a client beside a smaller one sent three per keystroke. On loopback nobody could tell.
- **Bytes per action.** A page load fetched 3.4 MB uncompressed every time, and the first scroll-up of a long history about 1 MB of JSON.

**Rules:**

1. A latency result is only true at the input rate it was measured at. The first slow-link experiment pressed keys 400 ms apart, more than every delay it injected, so nothing ever queued and it reported the transport as free of head-of-line cost. Measure a burst faster than the link's round trip as well as a single action.
2. When a change adds a request to something the user does repeatedly (a key, a pointer move, a resize, a model update), pin the count in a unit test: N inputs in, at most M requests out. Counts do not depend on the machine, so this gates on every push. `keyBatching.test.ts`, `clientSizeReport.test.ts`, `sizeActor.test.ts` and `resizeMachine.test.ts` are the pattern. `packages/tmuxy-ui/scripts/measure-requests.mjs` (`npm run perf:requests`) counts the same thing through the real app, with the bytes that came back, and fails on its budgets: a page load, a reload, typing alone and beside a smaller client, a window drag, a wheel flick over a mouse program, the first scroll-up of a long history.
3. When a change adds a wait for an answer before the next send, it needs a run over a delayed link before it ships ([PERFORMANCE.md](PERFORMANCE.md), Axis B).

## Test What the Feature Does, Not How It Works

Bad test: "After split-window, XState context has 2 panes and the DOM has 2 `.pane-layout-item` elements."
Good test: "After split-window, two terminal areas are visible, each with non-zero size, and typing in one does not affect the other."

Bad test: "Float pane has `border-color: rgb(0, 205, 0)` in computed style."
Good test: "Float pane is visible (has area > 0), shows terminal content, and accepts keyboard input that produces visible output."

The bad tests would pass even if the float were invisible due to overflow clipping. The good tests would catch it.

## User Paths Over Adapter Calls

Tests should exercise features the way a user would trigger them, not the way the code internally implements them.

- If a user creates a float by typing `tmuxy pane float` in the terminal, the test should type that command in the terminal — not call `ctx.session._exec('break-pane ...')`.
- If a user closes a float by clicking the X button, the test should click the X button — not call `tmux kill-window`.
- If a keyboard shortcut triggers an action, the test should press that keyboard shortcut.

When a test uses an internal adapter call instead of the real user path, it skips the entire chain that can break: shell script execution, tmux command routing, control mode event propagation, React state updates, and DOM rendering. This is exactly the chain where bugs live.

**Exception:** Setup steps that aren't part of the feature under test can use adapter calls for speed. For example, splitting panes as a prerequisite for testing float behavior is fine via adapter. But the float creation itself must go through the user path.

## One Feature, One Test

Each test should cover one user-visible behavior end-to-end. Do not split a feature into "check state" and "check DOM" and "check style" as separate tests — that creates the illusion of coverage while missing the integration between them.

A float pane test should, in a single test:

1. Create the float (via user path)
2. Verify it appeared visually (bounding rect, visible content)
3. Interact with it (type, see output)
4. Close it (via user path)
5. Verify it is gone

Do not write five separate tests for these steps. The value is in the chain.

## Does This Test Earn Its Place?

Three questions for a new test, and for any test you touch; a "yes" to any one of them is a test to delete or fold into its neighbour. Sixty cases went in one pass once these were asked, and none had ever caught a tmuxy bug.

1. **Could it fail only if a dependency changed?** A test of `thiserror`'s `Display`, of `vt100` measuring an emoji, of Effect's `catchTags`, of a derived `Default` — tests the library, not the product.
2. **Is there another test in the file that fails for the same reason?** Every `-h` row beside its `--help` row; six copy-pasted direction tests that differ in one string; a "renders the container" test before a test that renders the container and then checks its contents. Tables and `test.each` are for the rows that differ in data, not for repeating a row.
3. **Does it assert something the code never does?** A hook that never sends an event, asserted not to send it; a store rejection whose error type is never checked; a test helper tested instead of the thing it stands in for. These pass forever and say nothing.

The matching rule for waits: a wait names the **event** it expects, never a count of events or a state derived from one. A count is satisfied by a late report of the previous event; an optimistic client state is set before anything happened; tmux's current pane during a group swap is whichever window the swap is passing through. Where no settled signal exists, a fixed wait with a comment saying why is the honest choice, and `BLIND_WAIT_CEILING` in `bin/ci/blind-waits.mjs` exists to make it explicit, not to be ratcheted to zero. It counts JavaScript sleeps in the suites and stories, shell `sleep` in the CLI suite and the clock's sleeps in Rust test code.

An E2E assertion waits too. `tests/helpers/wait.js` has `waitUntil` (poll until something holds) and `settled` (read until the reading stops changing, for a check that something stays as it is); both fail naming what they waited for and what they last saw. The lint rule `tmuxy/no-unsettled-expect` refuses `expect(await …())` on any call not named `waitFor…`, `waitUntil…` or `settled`, nor listed in `eslint.config.mjs` as returning an arrived value. The sites older than the rule are counted per file in `unsettledExpects` (`bin/ci/ratchets.json`); a count only goes down. `jest/no-focused-tests` refuses a focused test under `tests/`.

## Assertions That Catch Real Bugs

For every assertion, ask: **"What bug would make this assertion fail?"** If you cannot name a specific, plausible bug, the assertion is not useful.

| Assertion | Bug it catches |
| --- | --- |
| Float container bounding rect > 100x100 | Overflow clipping, zero-height parent, missing content |
| Typed text appears within the visible area of the float | Keyboard routing broken, content not rendering, wrong pane targeted |
| Float is gone after close AND no orphan tmux window | Close handler broken, tmux window leak |
| Background pane still interactive after float closes | Focus not restored, keyboard routing stuck |

| Assertion | What it does NOT catch |
| --- | --- |
| `getComputedStyle(fc).borderColor === green` | Border on invisible element |
| `log.textContent.includes(token)` | Text in DOM but clipped/hidden |
| `floatPanes.length === 1` | Float exists in state but not rendered |
| `keyboardOwner.kind === 'float'` | Focus set but keyboard not actually routing |

See [TESTS-E2E.md](TESTS-E2E.md) for these sections: E2E Tests; Interaction-Latency Tests; Desktop (Tauri) Tests; Debugging.

See [TESTS-STORYBOOK.md](TESTS-STORYBOOK.md) for these sections: Storybook Tests; UI checks, whose own page is [TESTS-UI-CHECKS.md](TESTS-UI-CHECKS.md) (the app compared with a plain mock of the design, still and in motion).

## What Not to Test

- Framework behavior (React renders components, XState transitions on events)
- CSS values in isolation (computed styles without visual verification)
- Internal state that has no user-visible consequence
- Implementation details that could change without affecting the user experience
- Third-party libraries doing what their docs say they do

## Running Tests

```bash
npm run lint                               # ESLint: tests/ and tmuxy-ui
npm test                                   # Vitest once: the UI, and the scripts' own tests
cargo test --workspace                     # Rust (needs tmux on PATH)
npm run test:cli                           # CLI suite, hermetic: a mock tmux on a socket of its own

npm run test:e2e                           # Web E2E + snapshots; starts its own server if needed
npx jest tests/2-layout-navigation.test.js # One E2E file

npm run storybook -w tmuxy-ui              # Storybook dev server (required for probes)
npm run test-storybook -w tmuxy-ui         # Probe all non-v86 stories
npm run test-storybook:v86 -w tmuxy-ui     # Probe v86 stories (shared engine)

bin/fuzz 10                                # Parser fuzzing, 10 min, capped to 2 cores and 4G (cargo test runs 48 cases per target)

npm run test:tauri                         # Tauri E2E (Linux: tauri-driver, Xvfb, WebKitWebDriver: `webkitgtk-webdriver`, `webkit2gtk-driver` before Ubuntu 26.04)

# Interaction latency (needs a running server; --cdp reuses the dev browser)
npm run perf:interactions -- --url http://localhost:9000 --out tests/perf/interaction-report.json
npm run perf:compare -- --report tests/perf/interaction-report.json

# Requests and bytes per user action, against budgets (needs a running server)
npm run perf:requests -- --url http://localhost:9000
```

### No suite touches a tmux server someone works in

The suites kill panes, windows and whole servers, and they are usually started from a pane of the tmuxy being developed. The CLI suite is kept off that session by construction. The E2E and desktop suites are kept off it by the socket they are given and a list of the ones they refuse, so a server someone started under another name is still theirs to name:

| Suite | Its tmux | What stops it reaching another |
| --- | --- | --- |
| CLI (`tests/cli/`) | A mock, never a real one | A socket name and a tmux socket directory (`TMUX_TMPDIR`) made for the run and handed to every CLI under test. No child process starts unless its environment is sealed to them: no inherited `$TMUX`, no `TMUX_BIN`, the mock first on `PATH`, never the socket names people work in (`tmuxy`, `tmuxy-dev`, `default`, `tmuxy-test`). A socket found in the run's directory afterwards fails the run. `tests/cli/helpers/seal.js`, `tests/cli/setup/` |
| Web E2E, desktop | A real tmux on `tmuxy-test` | Every child is given the socket with `$TMUX` and `$TMUX_PANE` removed, and a `TMUX_SOCKET` that is `tmuxy`, `tmuxy-dev` or `default` (by name, or by its path in tmux's own socket directory) or the one the shell runs in is refused (`tests/helpers/tmux-socket.js`, `tests/helpers/live-socket-guard.js`). A web run stops only the servers it owns ([TESTS-E2E.md](TESTS-E2E.md)) |
| Rust | A scratch server per test binary, on a socket named after its pid | `tmuxy-core/tests/common/scratch.rs`. The server drops an inherited `TMUX_SOCKET` from its own environment, which its hooks would otherwise follow to another server |

To run any of them by hand from inside tmux, and a script that is none of these, give the run a tmux socket directory of its own and nothing of the shell's: `TMUX_TMPDIR` set to a short private directory (a socket's path has about a hundred characters), with `TMUX`, `TMUX_PANE`, `TMUX_BIN` and `TMUX_SOCKET` unset. No socket name then resolves to a server someone works in.

A new helper that starts a child process in `tests/cli/` takes its environment from `scriptEnv()` or `sealedEnv()` (`tests/cli/helpers/env.js`); anything else throws before the child runs. `tests/cli/harness-seal.test.js` holds each refusal.

### Fuzzing the parsers

`packages/tmuxy-core/tests/fuzz_parsers.rs` throws random, hostile input at the parsers that read what tmux writes and what a pane's program prints: the control-mode framing, the octal escapes of pane output, terminal sequences and OSC strings through the state aggregator, and image sequences. Each target states a property (no panic, nothing grows without bound, pane output never passes for tmux's framing, every pane keeps its size and its cursor), not one input. `cargo test` runs a few dozen cases each; `bin/fuzz` and the nightly fuzz workflow run tens of thousands under a time, memory and core cap. A failure is shrunk and saved to `fuzz_parsers.proptest-regressions`, which replays it first on every later run: commit it with the fix.

### Real tmux as the oracle

`bin/record-tmux-corpus` records every byte the local tmux writes on a control-mode connection, on a server and socket of its own, while a pane prints `tests/corpus/pane-output.bin` (then `pane-output-bytewise.bin` a byte at a time, so tmux cuts a character across `%output` lines) and the commands of `tests/corpus/commands.txt` go in one at a time. The transcript lands in `tests/corpus/tmux-<version>/control-mode.out`; `packages/tmuxy-core/tests/tmux_corpus.rs` replays each one and holds tmuxy to what tmux itself said: one reply per command with tmux's verdict, the pane's bytes whole, and the screen, cursor and title of tmux's own `capture-pane` and `display`. Record a corpus for a new tmux version by running the script with `TMUX_BIN` pointing at it, and commit the directory.

### Transient-frame checks

End-state assertions miss single-frame flashes during layout transitions (a bare window, an empty active pane, an unexpected dim, a collapsed box or a phantom chrome tab). `watchTransientFrames` in `tests/helpers/transient-frames.js` samples every `requestAnimationFrame` during a transition and runs `findTransientAnomalies` (unit-tested in `bin/e2e-transient-frames.test.mjs`) on the recorded frames. `tests/2-layout-navigation-transient.test.js` runs in the `layout` shard across pane group switches, splits and closes, zoom and unzoom, float open and close, and tab create, switch and close.

## Known Gaps

| Gap | Evidence |
| --- | --- |
| No check is required to merge | `main` has no branch protection; its ruleset only blocks deletion and force-push. A red `lint-and-tests` run does not stop a merge. |
| The packaged macOS app is only tested after merge | The Linux desktop smoke test runs on PRs (`desktop` in `lint-and-tests.yml`), but `build-app.yml` — which builds the macOS app and runs the sparse-PATH test — triggers only on tags, a daily cron and manual dispatch. Dispatch it before tagging when a change touches the desktop app or packaging. |
| Firefox runs in no suite | The E2E matrix drives Chromium and one suite drives Playwright's WebKit (`tests/11-webkit.test.js`); nothing drives Gecko. A drag over a pane selected and copied nothing in Firefox, and a clipboard write the browser refused was announced as copied in Firefox and Safari, until both were found by hand with real Firefox (geckodriver) and WebKitGTK (WebKitWebDriver). Their unit tests pin the two conditions; a Gecko E2E shard would catch the next one. WebKitGTK also delivers Shift+Tab as `key: "Unidentified"` (code `Tab`), which sent nothing until a unit test fed that keydown. |
| macOS WKWebView gets no functional desktop suite | `tests/tauri/` is Linux-only (`tests/tauri/helpers/xvfb.js`, `tests/tauri/helpers/tauri-driver.js`); macOS only gets `tests/smoke/smoke-test.js`, post-merge. |
| Almost nothing runs over a slow link | The E2E matrix, the story probes and the interaction gate all sit on loopback ([The Loopback Trap](#the-loopback-trap)). Request counts are pinned by unit tests; time over a delayed link is not measured on a push ([PERFORMANCE.md](PERFORMANCE.md), Axis B). The HTML preview (one request per resource, in a row) is known and not yet bounded. |
| Output flood tests are light | The heaviest is `tests/5-stress-stability.test.js` Scenario 17: `yes \| head -500` and `seq 1 2000`. No sustained, multi-megabyte or backpressure test exists, and the latency gate measures no output throughput. |
| Uncovered crates and scripts | The `packages/tmuxy-demo` site has no tests (only its agent-docs build script does) and `deploy-demo.yml` deploys without testing. |
| `deltaProtocol.ts` is largely untested in substance | A one-off Stryker run scored it at 24.96% (285 surviving mutants, 175 lines with no coverage) despite unit and property tests existing for it; most survivors were the conditional-spread guards the property tests exercise without asserting on. |

## Related

- [ARCHITECTURE.md](ARCHITECTURE.md) — the components each test tier covers
- [PERFORMANCE.md](PERFORMANCE.md) — the benchmark and probe harnesses that share this infrastructure
- [COPY-MODE.md](COPY-MODE.md) — how to drive copy mode from a test through real user input
- [TMUX.md](TMUX.md) — the control-mode constraints test sessions must respect
- [INVARIANTS.md](INVARIANTS.md) — the cross-layer promises and which test enforces each; the `—` cells are where a new property test belongs
