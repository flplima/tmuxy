# Storybook Tests

The deterministic and v86 Storybook probes. Part of [TESTS.md](TESTS.md).

## Storybook Tests

Two tiers, cheapest first. All play functions follow the same rules as E2E tests (real user paths, visible-rect assertions, unique sentinels).

| Tier | What runs | Where |
| --- | --- | --- |
| Deterministic probe (`npm run test-storybook -w tmuxy-ui`) | Every non-`v86` story + its play function, fresh Chromium page each, 1280x800, 3 at a time | CI: `storybook-probe` (blocking) runs the commit tier with the axe pass — `PROBE_TIER=commit` leaves out stories tagged `nightly`. Every story runs nightly in `nightly-v86.yml` (`deterministic`) |
| v86 probe (`npm run test-storybook:v86 -w tmuxy-ui`) | Every `v86`-tagged story on ONE shared page (real tmux in the x86 emulator, snapshot-reset between stories; a cold-booted engine for the story after a failure, and no retry) | CI: `storybook-v86-probe` runs the gate, blocking: `PROBE_TIER=gate` takes the stories tagged `gate` (the optimistic split's timeline and rollback, the divider-drag resizes, and the demo site's start). The full sweep moved to the nightly `nightly-v86.yml`; see [When the nightly reports](#when-the-nightly-reports) |

The `v86` tier needs two gitignored artifact sets that Storybook mounts as static dirs (`.storybook/main.ts`): `packages/tmuxy-wasm/pkg` from `npm run build:wasm` (needs the `wasm32-unknown-unknown` target and a `wasm-bindgen` CLI matching the version in `Cargo.lock`), and `packages/tmuxy-ui/v86-assets` from `npm run fetch:v86-image -w tmuxy-ui` plus `npm run build:v86-snapshot -w tmuxy-ui` (needs the `i686-unknown-linux-musl` target for the guest's `tmuxy-verbs`; Node 22.15 or later, for the snapshot's zstd). Without them the `V86AppHarness` stories render the app's Connection Error screen with a failed dynamic import of `/wasm/tmuxy_wasm.js`. The snapshot build writes two machine states: `tmux-state.bin.zst`, which a story restores unless it names another (`V86AppHarness`'s `snapshot`), and `demo-state.bin.zst`, the demo site's, its showcase built in (`scripts/demo-showcase/`). `Scenarios/Application Demo Start`, in the gate, restores the second and checks what a visitor sees: both tabs, the pane group's two tabs, the rendered preview and the picture, so a showcase the build no longer finishes, or a picture that never comes back after the restore, fails there. Both directories must at least exist for Storybook to start; the `storybook-probe` CI job creates them empty because it only runs the deterministic tier. The `v86` tag is set at the meta level of a story file; `probe-stories.mjs` excludes it and `probe-spikes.mjs` selects it. The `gate` tag is set per v86 story and is the push's v86 set: tagging a story puts it in the blocking job, with no id list to keep in step. The `nightly` tag is set per story (`tags: ['nightly']` on the export) and is the story-side of [Tiers](TESTS-LAYERS.md#tiers-per-commit-nightly-and-before-a-release): frame-sampled animations, render-count budgets and language sweeps carry it, and `PROBE_TIER` decides whether a run takes them.

**Seeing the raw tmux TUI.** The toolbar's "tmux view" global (`.storybook/preview.ts`, decorator in `src/stories/tmuxView.tsx`) attaches a second, read-only tmux client on the guest's VGA console and shows that console's text and cursor as the machine's worker reads them back (`V86Engine.watchScreen`, polled only while the panel is open) — tmux drawing its own borders, status line and cursor, no tmuxy code involved, though without its colours, which v86's text-only screen in a worker does not keep — either beside the story or as a cell-aligned translucent overlay. It applies to the shared-engine `Scenarios/Application` stories; use it to eyeball what tmux thinks the screen looks like versus what tmuxy rendered.

Both probes expect a running Storybook (`npm run storybook -w tmuxy-ui`). CI runs the **dev** server (no build step needed; on-demand compilation). Filter either probe to specific stories by id substring: `npm run test-storybook:v86 -w tmuxy-ui -- split-optimistic resize-pane-drag`. Set `PROBE_TIMINGS_JSON=<path>` to write per-story timings. The fonts a story's wide-glyph checks depend on are `bin/toolchain`'s `chromium-fonts` package set — the list CI installs and `bin/install-dev-tools` installs in a container, so the two measure a CJK or emoji cell the same way; a host without them sees every fullwidth glyph as a narrow fallback and fails those stories for a reason that has nothing to do with the code.

### When the probe goes red

The probe used to report `playFunctionThrewException` and nothing else, which is why it became the single biggest source of red `main`. It now writes a screenshot, a DOM dump and the real error with its stack to `packages/tmuxy-ui/probe-artifacts/` (gitignored, uploaded by CI on failure), and prints page and console errors.

To reproduce a CI failure locally, the knobs are `PROBE_REPEAT`, `PROBE_CONCURRENCY`, `PROBE_CPU_THROTTLE` (renderer throttling — a loaded runner is usually what a "flaky" story is actually reacting to) and `PROBE_A11Y=0`.

**Quarantine** (`packages/tmuxy-ui/scripts/probe-quarantine.json`) is the one way a known failure stops gating, and it is deliberately hard to abuse: every entry needs a reason and a `YYYY-MM-DD` expiry, after which it blocks again; there is a hard cap on how many entries may exist; and a malformed or over-cap file makes the probe exit without running anything. A quarantined story still runs and is still reported — it just does not fail the job, and it is listed as ready to remove once it passes.

A quarantined story that fails by **timing out** is the one kind quarantine must not hide: it sits at the per-story deadline on every push, reports nothing new, and once cost the commit probe two minutes a run for weeks before anyone looked. Its entry carries `failure: "probe-timeout"`, and the story must then also carry the `nightly` tag — the commit-tier probe refuses to run otherwise. The probe prints the ten slowest stories of every run, and names any shielded timeout whose entry does not declare it.

### When the nightly reports

The nightly sweep (`nightly-v86.yml`) runs every story, and a story that fails is run again that night, alone, on a fresh runner. From the two runs each story gets one verdict for the night — pass, flaky (failed once) or confirmed (failed twice) — and the ledger of the last nights decides what is reported and whether the tracking issue opens or closes. The verdict table and the rules are in [NIGHTLY-SWEEP.md](NIGHTLY-SWEEP.md#what-changed) (`packages/tmuxy-ui/scripts/lib/nightly-ledger.mjs`).

A reported story is fixed, not retried: the second run already was the retry. Reproduce it with `PROBE_REPEAT` and `PROBE_CPU_THROTTLE` as above. When it fails one run in ten, the story is waiting on time where it should wait on a state.

### Step animations, don't sample them

A story that asserts how an animation looks must not sample real frames. A CSS transition of 80ms is about five frames, and a runner that drops two of them leaves no sample mid-fade: the story then fails one run in ten while the product is fine (`FocusCueNeverHardFlips` did, before it stepped the fade).

Read the transition instead. `getAnimations()` returns a running CSS transition as an object; a story pauses it, sets its `currentTime` to each point it wants to check, and reads the computed style there. A MutationObserver on the element catches the class change before the next frame, so no part of the fade has run yet. `stepFocusCueOnElement` in `src/stories/animationStoryHelpers.ts` is the model. A transition that is missing is itself the failure a "hard flip" assertion looks for.

### Accessibility

Every story is scanned with axe-core (already installed via `@storybook/addon-a11y`) once its play function settles — on every push (`storybook-probe`) and nightly over the full set (the `deterministic` job of `nightly-v86.yml`). The scan was nightly-only while every blocking rule sat in quarantine; with the quarantine empty it gates, and `PROBE_A11Y=0` is a local knob for a run that wants only the play functions. **`critical` and `serious` violations fail the job; `moderate` and `minor` are printed only.** A story that navigates its own page is recorded as skipped rather than failed.

### Choosing a harness

- **`FixtureApp` / `FixtureProvider`** (`src/stories/FixtureHarness.tsx`, deterministic): component behaviour, optimistic-update timing that needs controlled latency (`commandDelayMs`) or forced rejections (`failCommand`), animation, render and glitch budgets. They replay states recorded from real tmux (below), so what a story shows is a screen tmux drew; `FixtureProvider` puts a single component inside the app's context.
- **`V86AppHarness`** (`src/stories/StoryHarness.tsx`, real tmux): anything whose bugs live in the real chain — command transport, control-mode parsing, reconcile timing, `%output` rendering, tmux's own replies. If a story asserts "tmux did X", it belongs here. If the behaviour is already driven end to end by a `tests/*.test.js` suite, it belongs there instead, not in both.

### Recorded fixtures

A fixture-tier story starts from a state recorded from real tmux and names the commands that move it to another: `FixtureAdapter` (`src/stories/fixtures/FixtureAdapter.ts`) answers a command matching one of the story's transitions with the recorded state it names, and leaves the state alone for any other command. It imitates nothing, so a story that waits on a command's effect has to script it.

Recordings are made by `scripts/record-story-fixtures.mjs` from the scenarios in `src/stories/fixtures/scenarios/` — one module per recording, a list of steps (`src/stories/fixtures/scenario.ts`): tmux commands, spelled by the app's own `toTmuxCommand` where the app sends them, files to write, a client size, text to wait for, preview documents to keep. Each scenario runs against a fresh tmux server on a socket and a port of its own, through the real tmuxy server, with a scratch home and a plain bash at a `$ ` prompt, and the state after every step goes to `src/stories/fixtures/gen/<scenario>.json`. A recording carries nothing of the machine it was made on, and two runs write the same bytes. Re-record (`node scripts/record-story-fixtures.mjs [name…]` in `packages/tmuxy-ui`, after a release build of the server) when the wire state changes shape or a scenario changes; a recording cannot re-tile panes for a client size it was not made at, which is why the stories about a column reflowing the grid are `v86` ones.

### Immediacy assertions (optimistic rendering)

"Immediate" is measured, not assumed: arm `armPaintProbe` (`src/stories/immediacy.ts`) just before the input, and assert the first matching DOM mutation lands within a few animation frames (≤5 absorbs userEvent dispatch overhead; a real round-trip takes dozens). A painted `__placeholder_*` pane id is itself proof of optimism — the server never emits one. After the optimistic paint, assert the reconcile is invisible: no pane-node removals (`LayoutMutationRecorder`), no highlight flaps (record the class/attribute history with a MutationObserver — polling misses one-frame reverts).

### Glitch budgets

`src/stories/glitchRecorder.ts` is the one glitch detector: MutationObserver-based node-flicker/attribute-churn detection plus rect sampling for size jumps, with the collector (runs in the page) separate from the classifier (pure). Stories use its `GlitchRecorder` in-page; the Jest helper `tests/helpers/glitch-detector.js` loads the same file through Node's own loader (Node strips the types, so the file keeps to erasable syntax), serialises the collector into the page with Playwright and classifies the recording in Node. Budgets are code: one `src/stories/glitch-thresholds.json` — loosening a budget is a reviewable diff, not a silent drift.

`src/stories/resizeGlitch.ts` (`ResizeGlitchRecorder`) is the resize-specific counterpart: it logs every pane's `top`/`left`/`width`/`height` — from both the inline-`style` MutationObserver (every React commit, so a 1-frame revert can't hide) and an rAF rect sampler — and flags any A→B→A _reversal_. A threshold-on-consecutive-frames detector misses these; a value that leaves and returns does not. It samples the outer box (top/left/width/height, via style + rAF) AND each pane's terminal-content top (`[role=log]`) — the content shifts a row when the header appears/disappears even while the box stays the same size. Because the resize stories drive a MONOTONIC drag, any reversal is a real glitch: a mid-drag grid shift, the pane flashing back to an old size after mouse-up, or an uninvolved pane's content jumping up a row. See `Scenarios/Application` → `ResizePaneDrag` (horizontal), `ResizePaneDragVertical` (stacked), `ResizePaneDragGrid` (2x2 tiled — a whole-band resize).

### Render budgets

`src/components/renderLog.tsx` places `LogProfiler` markers inside key components; each marker records one entry per RENDER of its host component to `window.__tmuxyRenderLog` when a story enables it (`enableRenderLog()` before mount). Budgets assert render counts per component id (e.g. typing into pane A must not render `Pane:B` or `WindowTabs`). React's own `<Profiler onRender>` is deliberately not used — it over-reports in this tree, firing for subtrees that fully bailed out. MutationObserver cannot see this class of waste — a re-render that produces identical DOM still costs CPU.

## UI checks

The `UI checks/` stories (`packages/tmuxy-ui/src/stories/ui-checks/`) hold the app to its design. Each shows a plain mock of the design on the left and the app on the right, both over the same recording, and compares what the two draw.

**The frame** (`UiCheckFrame.tsx`) shows a session of 80 columns by 24 rows. The recordings are the UI checks' own, the `ui-check-*` scenarios: each is a scenario other stories use, recorded again at 80 x 24 (`atSize` in `scenario.ts`), so those stories keep their size. The two frames are scaled as a whole, by one factor, to fill the canvas width with a small gap, and again when the canvas is resized. The scale is a CSS `transform`, which leaves layout alone: the app and the mock lay out at their own size, the app measures the grid tmux drew (its cell measurement and its cursor overlay divide by any scale above them), and every comparison divides what it reads off the screen by the scale, so a 1px tolerance is 1px of the unscaled layout on any canvas.

**The mock** is `UiMock.tsx` and one stylesheet, `uiMock.css`: plain elements, no app component and no state machine. It draws what the design mocks draw (the tab strip, panes on tmux's cell grid with a header of icon, title and close, the active pane's header and outline, the status line, a float) from a plain description, `MockScene`, which `mockScene.ts` builds from the recorded state the app story replays. Every colour and size in the stylesheet is the theme's token, so the mock follows the theme that is on; a person can read the stylesheet and say whether it is the design. Two numbers come from the page: the cell (the terminal font's advance, snapped as the grid snaps it) and the theme's padding, whose share-out over tmux's splits is the app's own rule (`domain/paneSlack.ts`). Where the app departs from the design mocks on purpose (the cell grid's gaps and radii, a contrast-raised colour, the header's bottom line, a close on every tab), the stylesheet follows the app and says why at the rule. A mismatch that looks like an app bug is fixed in the app or reported, never absorbed by the mock.

**Static checks** (`UI checks/Static`, every push) put a theme face on and compare, for every pane, tab and the status line, the box relative to each frame and the paint (`drawnCompare.ts`). A mismatch names the piece and both values. To add one, call `check(theme, mode, recording)` in `UiChecks.stories.tsx`; a piece of chrome the mock does not draw yet goes into the stylesheet first, then into `drawnCompare.ts`.

| Compared | Tolerance | Why |
| --- | --- | --- |
| Card, header, title, close and text box of each pane; each tab; the status line | 1px | Both sides lay out fractional cells from the same measurement |
| Surface, outline, ring, header ground and image, header bottom line, title, tab text, ground and outline, status line ground and image | Channels within 1 of 255, alpha within 0.01; images and shadows as computed text | A colour comes back in whichever notation its value was written in |

**Motion checks** (`UI checks/Motion`, tagged `nightly` as every frame-sampled story is) write down how the UI should move as an anime.js timeline over the mock's elements (`motionReference.ts`): duration, easing, from and to. The durations and easings are the app's stated ones (`--transition-pane-enter`, `--transition-pane-size`, `float-appear`), copied rather than read from the page, because a token that drifted is the failure. `motionCheck.ts` runs the same action through the app's user path, samples the moving elements every frame stamped with the document timeline's time, and plays the mock on the left of the app for the eye. It then seeks the timeline to each sample's time and compares (`motionCompare.ts`): time zero is the start of the first CSS transition or animation of the motion, a sample must lie within the band the reference sweeps over its time plus or minus one 60Hz frame (an element's transition may start a commit later than the first), the motion's length must match the timeline's within that frame, and every property must move one way only. Seeking makes the reference exact at any time, so unlike [stepping](#step-animations-dont-sample-them) the check needs no frame at a given moment: every frame the page paints is held to it, and a page too busy to paint inside the motion leaves its ends, length and direction checked. Two motions have no check yet, their reduced-motion checks aside. A pane resize: on a loaded page its commit holds the main thread past its 150ms glide, so most runs paint no frame of it. A split: on a loaded page its 180ms morph sometimes reaches its end boxes some 50ms early, a cause not yet found.

| Motion | Reference |
| --- | --- |
| Close | The survivor takes the closed pane's room on `--transition-pane-enter`; the closed pane is gone at once |
| Zoom | The zoomed pane grows to fill the grid on `--transition-pane-zoom` |
| Stack | Both rows on `--transition-pane-size` |
| Open float | Opacity 0 to 1 and height from 85%, about its centre, on `float-appear` |
| Reduced motion | Tagged `reduced-motion`: the probe emulates `prefers-reduced-motion: reduce`, and every frame shows each pane where it started or where it ends, with no geometry transition of any length |

Once a check has judged, the mock plays its motion in a loop (`motionLoop.ts`: from, the motion, a hold, back), with pause and 0.25x, 0.5x and 1x buttons (`LoopControls.tsx`); the app on the right made its move once and shows the end state. The loop runs a fresh timeline built by the same motion, never the one the check seeked, and `loopCheck.ts` holds the buttons to what they say: 1x first, 0.25x makes a pass four times as long on the timeline's own clock, pause stops the box. Under reduced motion the mock shows the end and does not loop.

The `Every motion` docs page (`Motion.mdx`) lists every motion the app makes, one entry each in `motionList.tsx` with its timing from `motionReference.ts`, and demos each one with anime.js over plain mock pieces, with no app component. The `Every motion demo` story renders the same page so the probe scans it, and holds each demo's timeline to its constant.

anime.js is a devDependency of `tmuxy-ui` imported only from these stories, so it never reaches the app bundle.
