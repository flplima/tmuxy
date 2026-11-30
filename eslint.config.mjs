import js from '@eslint/js';
import globals from 'globals';
import jest from 'eslint-plugin-jest';
import fs from 'node:fs';
import noUnsettledExpect from './packages/tmuxy-ui/eslint-rules/no-unsettled-expect.mjs';

// The one-read assertions that predate `tmuxy/no-unsettled-expect`, per file:
// each count may only go down.
const { unsettledExpects } = JSON.parse(
  fs.readFileSync(new URL('./bin/ci/ratchets.json', import.meta.url), 'utf8'),
);

// A web E2E test reads the app through `window.app.view()`
// (packages/tmuxy-ui/src/machines/testView.ts), the screen or tmux, and drives
// it by user input: the machine's context and events change shape freely.
const appInternals = [
  {
    selector: "MemberExpression[property.name='getSnapshot']",
    message:
      "Read window.app.view(), the screen or tmux, not the machine's context (machines/testView.ts).",
  },
  {
    selector: "MemberExpression[object.property.name='app'][property.name='send']",
    message: 'Drive the app by user input, not by sending the machine its own events.',
  },
];

export default [
  // The scripts CI and the hooks run — bin/, tests/perf/, the demo's — under the
  // recommended rules with Node's globals. No lint read them before, so a
  // typo in one was a red job rather than a lint error. The UI package's
  // scripts are its own config's (ESLint resolves the config from each
  // file's directory): packages/tmuxy-ui/eslint.config.js.
  {
    files: [
      'bin/**/*.mjs',
      'tests/perf/**/*.mjs',
      'eslint.config.mjs',
      'vitest.config.mjs',
      'packages/tmuxy-demo/**/*.mjs',
    ],
    ...js.configs.recommended,
    languageOptions: { globals: globals.node },
    rules: {
      ...js.configs.recommended.rules,
      // An underscore names a parameter a signature needs but a body does not,
      // the convention the UI package's TypeScript rule follows.
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  // The Vitest tests beside those scripts: no skipped test, as in tests/.
  {
    files: ['bin/**/*.test.mjs', 'packages/tmuxy-demo/scripts/**/*.test.mjs'],
    plugins: { jest },
    settings: { jest: { globalPackage: 'vitest' } },
    rules: { 'jest/no-disabled-tests': 'error', 'jest/no-focused-tests': 'error' },
  },
  {
    files: ['tests/**/*.js'],
    plugins: { jest, tmuxy: { rules: { 'no-unsettled-expect': noUnsettledExpect } } },
    rules: {
      'jest/no-disabled-tests': 'error',
      'jest/no-focused-tests': 'error',
      'tmuxy/no-unsettled-expect': [
        'error',
        {
          // Helpers that return only once the value has arrived, besides
          // those named `waitFor…`, `waitUntil…` and `settled`.
          settled: [
            // The body of a response already received.
            'json',
            // Waits for the popup's navigation (3-rendering-protocols-browser).
            'openedTab',
            // Waits for the hook's writes (cli/cli-agent).
            'writesAfterHook',
          ],
          ceilings: unsettledExpects,
        },
      ],
      'no-console': ['error', { allow: ['error', 'warn'] }],
    },
  },
  {
    files: ['tests/helpers/**/*.js'],
    rules: { 'no-restricted-syntax': ['error', ...appInternals] },
  },
  // Ban tmux CLI calls in test helper files that handle user interactions.
  // Tests must exercise the real user path: browser keyboard → tmux → SSE → DOM.
  // tmuxExec/tmuxRun bypass the rendering pipeline and hide real bugs.
  {
    files: ['tests/helpers/pane-ops.js', 'tests/helpers/keyboard.js'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='tmuxExec']",
          message:
            'tmuxExec bypasses the rendering pipeline. Tests must verify via DOM, not tmux capture-pane.',
        },
        {
          selector: "CallExpression[callee.name='tmuxRun']",
          message:
            'tmuxRun bypasses browser input. Tests must send input via browser keyboard events.',
        },
        {
          selector: "MemberExpression[object.name='require'][property.name='call']",
          message: 'Do not dynamically require cli helpers in interaction code.',
        },
        ...appInternals,
      ],
    },
  },
  // Ban direct tmux calls in test files themselves (the .test.js files): input
  // goes through the browser, and the one sanctioned way to reach tmux is
  // tmuxExec() for environment setup and ground-truth reads.
  // Exceptions: tauri tests (different architecture, no browser DOM).
  {
    files: ['tests/**/*.test.js'],
    ignores: ['tests/tauri/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='tmuxCmd']",
          message:
            'Do not build tmux command lines in test files. Use runCommand() and verify output in the DOM, or tmuxExec() for setup/ground truth.',
        },
        {
          selector: "CallExpression[callee.name='tmuxRun']",
          message: 'tmuxRun bypasses browser input. Use typeInTerminal() + pressEnter() instead.',
        },
        // Direct child_process use bypasses both the user-path rule above and
        // the tmux socket isolation. Environment setup and sanctioned
        // ground-truth reads go through tmuxExec() in helpers/tmux-socket.js.
        {
          selector: "CallExpression[callee.name='execSync']",
          message:
            'Do not shell out directly from test files. Use tmuxExec() from helpers/tmux-socket.js (setup/ground-truth only) or a session helper.',
        },
        {
          selector: "CallExpression[callee.name='require'][arguments.0.value='child_process']",
          message:
            'Do not import child_process in test files. Use tmuxExec() from helpers/tmux-socket.js.',
        },
        ...appInternals,
      ],
    },
  },
];
