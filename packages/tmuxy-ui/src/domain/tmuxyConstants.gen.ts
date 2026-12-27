// Generated from tmuxy-core by packages/tmuxy-core/tests/generated_constants.rs; do not edit.
// Rewrite with UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants

/** What a script run that settles or re-lists is marked with (`tmux_compat::SETTLE_TAG`, `RELIST_TAG`). */
export const SCRIPT_EFFECT_TAGS = {
  settle: 'TMUXY_EFFECT=settle',
  'relist-windows': 'TMUXY_EFFECT=relist-windows',
} as const;

/** The lines `tmuxy-widget-preview` prints (`constants::preview_lines`). */
export const PREVIEW_LINES = {
  noTheme: '__NO_THEME__',
  file: '__FILE__:',
  rev: '__REV__:',
  data: '__DATA__:',
} as const;

/** The pane options of a pane's state, its program's words, its label, its widget and its restore word (`tmux_options`). */
export const PANE_OPTIONS = {
  state: '@tmuxy-pane-state',
  status: '@tmuxy-pane-status',
  label: '@tmuxy-label',
  widget: '@tmuxy-pane-widget',
  restore: '@tmuxy-pane-restore',
} as const;

/** The session parked pane-group members live in (`STASH_SESSION`). */
export const STASH_SESSION = '__tmuxy_stash';

/** A pane's title with tmux's host-name seed filtered out (`tmux_formats::APP_PANE_TITLE`). */
export const APP_PANE_TITLE = '#{?#{==:#{pane_title},#{host}},,#{pane_title}}';

/** True while a pane runs the preview widget (`preview::pane_previews_format`). */
export const PANE_PREVIEWS = '#{==:#{@tmuxy-pane-widget},preview}';

/** The core's error for a command tmux did not answer in time (`monitor_core::REPLY_TIMED_OUT`). */
export const REPLY_TIMED_OUT = 'tmux did not answer in time';

/** Shells, by the basename of the program a pane runs (`constants::SHELLS`). */
export const SHELLS = [
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'mksh',
  'tcsh',
  'csh',
  'nu',
  'elvish',
  'xonsh',
] as const;

/** `1` while the shell a pane was started as is in front of it (`empty_prompt::own_shell_in_front`). */
export const OWN_SHELL_IN_FRONT =
  '#{&&:#{||:#{==:#{pane_current_command},sh},#{||:#{==:#{pane_current_command},bash},#{||:#{==:#{pane_current_command},zsh},#{||:#{==:#{pane_current_command},fish},#{||:#{==:#{pane_current_command},dash},#{||:#{==:#{pane_current_command},ksh},#{||:#{==:#{pane_current_command},mksh},#{||:#{==:#{pane_current_command},tcsh},#{||:#{==:#{pane_current_command},csh},#{||:#{==:#{pane_current_command},nu},#{||:#{==:#{pane_current_command},elvish},#{==:#{pane_current_command},xonsh}}}}}}}}}}}},#{||:#{==:#{pane_start_command},#{default-command}},#{==:#{pane_start_command},"#{default-command}"}}}';

/** The `sh` test that holds while a pane's shell waits at its line editor (`empty_prompt::SHELL_HOLDS_TERMINAL`). */
export const SHELL_HOLDS_TERMINAL =
  't=$(ps -o tpgid= -p #{pane_pid}) && g=$(ps -o pgid= -p #{pane_pid}) && [ -n "$t" ] && [ $t -eq $g ] && stty -a <#{pane_tty} | grep -q -- -icanon';

/** The window types tmuxy's chrome is tagged with (`WindowType`); an untagged window is a tab. */
export const CHROME_WINDOW_TYPES = ['float', 'sidebar-left', 'sidebar-right', 'hidden'] as const;

/** The `@tmuxy-pane-state` words tmuxy knows, in attention order (`PaneStateName`). */
export const PANE_STATES = ['needs-input', 'error', 'unread', 'working', 'idle'] as const;

/** What `tmuxy pane ask` holds a question and its answer to, in characters (`ask::prompt`). */
export const QUESTION_LIMITS = {
  questionChars: 500,
  choices: 6,
  choiceChars: 60,
  callerChars: 60,
  answerChars: 1000,
} as const;

/** Sidebar column widths and drag bounds, in cells (`sidebar_dock`). */
export const SIDEBAR_DOCK = {
  leftCols: 30,
  rightCols: 35,
  minCols: 16,
  maxCols: 120,
} as const;

/** The options a menu changes, by what the client calls them (`session::ManagedOption`). */
export const MANAGED_OPTIONS = {
  theme: '@tmuxy-theme',
  themeMode: '@tmuxy-theme-mode',
  cursorBlink: '@tmuxy-cursor-blink',
  smoothCursor: '@tmuxy-smooth-cursor',
  optionAsMeta: '@tmuxy-option-as-meta',
  sendAsk: '@tmuxy-send-ask',
  transparency: '@tmuxy-transparency',
} as const;

/** What a left sidebar runs, and a restore recognises (`session_snapshot::LEFT_SIDEBAR_WIDGET`). */
export const LEFT_SIDEBAR_WIDGET = '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-tree';

/** What a Customize pane runs, and a restore recognises (`session_snapshot::CUSTOMIZE_WIDGET`). */
export const CUSTOMIZE_WIDGET = '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-customize';

/** The name prefix a sidebar window is recognised by (`constants::SIDEBAR_WINDOW_PREFIX`). */
export const SIDEBAR_WINDOW_PREFIX = '__sidebar-';

/** What a client sends to move a stack's row; the monitor rewrites it (`layout::STACK_MOVE_VERB`). */
export const STACK_MOVE_VERB = 'tmuxy-stack-move';

/** What a client sends to take a folded row out of a stack beside a pane (`layout::STACK_LEAVE_VERB`). */
export const STACK_LEAVE_VERB = 'tmuxy-stack-leave';

/** What a client sends to fold a pane of the open row into its stack (`layout::STACK_JOIN_VERB`). */
export const STACK_JOIN_VERB = 'tmuxy-stack-join';

/** What marks a key binding as a plugin key's (`plugins::keys::MARKER`). */
export const PLUGIN_KEY_MARKER = '--trigger key';

/** The bundled scripts, in the data dir the config chain publishes to tmux (`paths::scripts_by_env`). */
export const SCRIPTS_DIR = '$TMUXY_DATA_DIR/bin/tmuxy';

/** The CLI dispatcher in the data dir's `bin/` (`paths::cli_by_env`). */
export const CLI_PATH = '$TMUXY_DATA_DIR/bin/tmuxy-cli';

/** The areas of the chrome's layout (`ui_layout::AREAS`). */
export const UI_AREAS = [
  'menu.app',
  'menu.pane',
  'menu.tab',
  'menu.selection',
  'status.left',
  'status.center',
  'status.right',
  'topbar.left',
  'topbar.actions',
  'topbar.right',
  'tab.left',
  'tab.right',
  'pane-header.left',
  'pane-header.right',
  'overview.card',
  'sidebar.left',
  'sidebar.right',
  'phone.bottom',
  'phone.keys',
] as const;

/** What a layout item can be (`ui_layout::Kind`). */
export const UI_ITEM_KINDS = [
  'builtin',
  'action',
  'text',
  'exec',
  'submenu',
  'separator',
  'panel',
] as const;

/** The kinds of item each area takes (`ui_layout::Area::takes`). */
export const UI_AREA_TAKES = {
  'menu.app': ['action', 'submenu', 'separator', 'builtin'],
  'menu.pane': ['action', 'submenu', 'separator', 'builtin'],
  'menu.tab': ['action', 'submenu', 'separator', 'builtin'],
  'menu.selection': ['action', 'submenu', 'separator', 'builtin'],
  'status.left': ['builtin', 'action', 'text', 'exec'],
  'status.center': ['builtin', 'action', 'text', 'exec'],
  'status.right': ['builtin', 'action', 'text', 'exec'],
  'topbar.left': ['builtin', 'action', 'text', 'exec'],
  'topbar.actions': ['builtin', 'action', 'text', 'exec'],
  'topbar.right': ['builtin', 'action', 'text', 'exec'],
  'tab.left': ['builtin', 'text'],
  'tab.right': ['builtin', 'text'],
  'pane-header.left': ['builtin', 'action', 'text'],
  'pane-header.right': ['builtin', 'action', 'text'],
  'overview.card': ['builtin', 'text'],
  'sidebar.left': ['panel'],
  'sidebar.right': ['panel'],
  'phone.bottom': ['panel', 'builtin'],
  'phone.keys': ['action'],
} as const;

/** What `tmuxy ui run` puts before its request in `@tmuxy-focus-request` (`ui_layout::RUN_REQUEST_PREFIX`). */
export const UI_RUN_REQUEST_PREFIX = 'run:';

/** Between the `text` items of the one query that expands them, so no `text` holds one (`ui_layout::TEXT_SEPARATORS`). */
export const UI_TEXT_SEPARATORS = ['␞', '␟', '␜', '␝'] as const;

/** The appearance options before a config has said (`theme::Appearance::default()`, tmuxy.defaults.conf's). */
export const DEFAULT_APPEARANCE = {
  activePaneOpacity: 1,
  activeTextOpacity: 1,
  animations: true,
  blur: false,
  confirmClose: true,
  cursorBlink: true,
  gesturePinchOverview: true,
  gesturePinchZoom: true,
  gestureSwipeTabs: true,
  inactivePaneOpacity: 0.7,
  inactiveTextOpacity: 0.7,
  nativeMenus: true,
  notify: true,
  opacity: 1,
  optionAsMeta: false,
  sendAsk: true,
  size: { mode: 'smallest' },
  smoothCursor: true,
  tabOverviewCols: 3,
  transparency: true,
} as const;

/** The prefix key tmuxy.defaults.conf sets. */
export const DEFAULT_PREFIX = 'C-a';

/** What `tmuxy-widget` prints before a widget's name (`constants::WIDGET_MARKER`). */
export const WIDGET_MARKER = '__TMUXY_WIDGET__:';

/** The buffer the client stages a paste in (`constants::PASTE_BUFFER`). */
export const PASTE_BUFFER = 'tmuxy-paste';

/** Which links a pane printed may be opened (`host::command::is_openable_url`). */
export const OPENABLE_URL = {
  schemes: ['http://', 'https://', 'mailto:'],
  forbidden: ['"', "'", '<', '>', '^', '`', '{', '}', '|', '\\'],
} as const;

/** The themes the app ships, as the server lists them (`theme::get_themes_list`). */
export const BUNDLED_THEMES = [
  { defaultMode: 'dark', displayName: 'Catppuccin', modes: ['dark', 'light'], name: 'catppuccin' },
  { defaultMode: 'light', displayName: 'Charmmy', modes: ['dark', 'light'], name: 'charmmy' },
  { defaultMode: 'dark', displayName: 'Default', modes: ['dark', 'light'], name: 'default' },
  { defaultMode: 'dark', displayName: 'Dracula', modes: ['dark', 'light'], name: 'dracula' },
  { defaultMode: 'dark', displayName: 'Fallout', modes: ['dark', 'light'], name: 'fallout' },
  { defaultMode: 'dark', displayName: 'Gruvbox', modes: ['dark', 'light'], name: 'gruvbox' },
  { defaultMode: 'light', displayName: 'Lisa', modes: ['dark', 'light'], name: 'lisa' },
  { defaultMode: 'dark', displayName: 'Nord', modes: ['dark', 'light'], name: 'nord' },
  { defaultMode: 'dark', displayName: 'Solarized', modes: ['dark', 'light'], name: 'solarized' },
  { defaultMode: 'dark', displayName: 'Tokyonight', modes: ['dark', 'light'], name: 'tokyonight' },
];
