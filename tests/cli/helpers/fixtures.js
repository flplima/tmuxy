/**
 * Canned tmux output for --json formatting tests.
 */

// Rows of LIST_PANES_JSON_FMT (packages/tmuxy-cli/bin/tmuxy-cli), TAB-separated
// since the command, the app-set title, the label and the folder are free
// text. The first pane declares no state; the second has a title, a label and
// a state, so the escaping path is covered too. The widget tag, the page's
// file and the file an opener opened come before the folder; these panes run no widget. cli-pane.test.js holds the
// column count to the format the CLI asks for.
const LIST_PANES_OUTPUT = [
  '%0\t@0\t120\t40\tzsh\t1\t\t\t\t\t\t\t/home/me',
  '%1\t@0\t80\t30\tvim\t0\tREADME.md\tlogs\tworking\t\t\t\t/home/me/"repo"',
].join('\n');

const LIST_PANES_JSON = [
  {
    id: '%0',
    tab: '@0',
    width: 120,
    height: 40,
    command: 'zsh',
    active: true,
    title: '',
    label: '',
    state: '',
    cwd: '/home/me',
  },
  {
    id: '%1',
    tab: '@0',
    width: 80,
    height: 30,
    command: 'vim',
    active: false,
    title: 'README.md',
    label: 'logs',
    state: 'working',
    cwd: '/home/me/"repo"',
  },
];

// list-windows format is TAB-separated (window_name is user-controlled):
// #{window_id}\t#{window_index}\t#{window_name}\t#{window_panes}\t#{window_active}\t#{@tmuxy-window-type}
const LIST_WINDOWS_OUTPUT = ['@0\t0\tmain\t2\t1\ttab', '@1\t1\teditor\t1\t0\ttab'].join('\n');

const LIST_WINDOWS_JSON = [
  { id: '@0', index: 0, name: 'main', panes: 2, active: true },
  { id: '@1', index: 1, name: 'editor', panes: 1, active: false },
];

// A session that also contains tmuxy's hidden windows — a float and both
// sidebar columns. `tmuxy tab list --json` must drop those, keeping only
// the two tabs.
const LIST_WINDOWS_WITH_HIDDEN_OUTPUT = [
  '@0\t0\tmain\t2\t1\ttab',
  '@1\t1\teditor\t1\t0\ttab',
  '@2\t2\tfloat\t1\t0\tfloat',
  '@4\t4\ttree\t1\t0\tsidebar-left',
  '@5\t5\tterminal\t1\t0\tsidebar-right',
  '@6\t6\tparked\t1\t0\thidden',
].join('\n');

// A window name carrying the characters that broke the old comma-joined,
// unescaped serializer: a comma (field shift) and a double quote (invalid JSON).
const LIST_WINDOWS_HOSTILE_OUTPUT = ['@0\t0\tbuild, "test"\t2\t1\ttab'].join('\n');

module.exports = {
  LIST_PANES_OUTPUT,
  LIST_PANES_JSON,
  LIST_WINDOWS_OUTPUT,
  LIST_WINDOWS_JSON,
  LIST_WINDOWS_WITH_HIDDEN_OUTPUT,
  LIST_WINDOWS_HOSTILE_OUTPUT,
};
