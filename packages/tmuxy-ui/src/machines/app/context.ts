import { PHONE_TREE_VIEW } from '../../domain/ui/phoneAreas';
import { pushSupported } from '../../infra/pushNotifications';
import type { AppMachineContext } from '../types/context';
import { DEFAULT_COLS, DEFAULT_ROWS, DEFAULT_CHAR_WIDTH, DEFAULT_CHAR_HEIGHT } from '../constants';
import {
  loadFontSizePref,
  loadPhoneSplitPref,
  loadTerminalFontOffsetPref,
  loadThemePref,
} from '../../infra/prefs';
import { getSessionFromUrl } from '../../infra/transport/endpoint';
import { DEFAULT_SIZE_POLICY } from '../../domain/gridFit';
import { appearancePrefs } from './appearance';
import { EMPTY_UI_LAYOUT } from '../../domain/ui/layout';
import { NO_UI_VALUES } from '../../domain/ui/itemValues';

/** The name of each state slice: its handlers in ./states/<name>.ts, its actions in ./actions/<name>.ts. */
export type StateName =
  | 'connection'
  | 'viewport'
  | 'layout'
  | 'tabOverview'
  | 'phone'
  | 'copyMode'
  | 'groupsAndFloats'
  | 'keyboard'
  | 'sidebars'
  | 'commandUi'
  | 'notifications'
  | 'uiPrefs'
  | 'gestures'
  | 'ask'
  | 'previewViews'
  | 'plugins'
  | 'activity'
  | 'palette';

/**
 * Maps every AppMachineContext field to the state slice that owns it.
 *
 * The tmuxy/state-field-ownership ESLint rule reads this map from this file
 * (keep it one `field: 'owner',` entry per line) — any `assign({...})` or
 * `assignCtx({...})` in states/<name>.ts or actions/<name>.ts may only mutate
 * fields whose owner is `<name>`, and the other files in machines/app/ own
 * none.
 *
 * The `satisfies` clause guarantees every context field is covered;
 * removing one or adding a new one without updating this map is a type error.
 */
export const FIELD_OWNERS = {
  connected: 'connection',
  error: 'connection',
  fatalError: 'connection',
  log: 'connection',
  sessionName: 'connection',
  serverHostname: 'connection',
  keybindings: 'connection',
  appFocused: 'connection',
  heldCommands: 'connection',
  heldOverflow: 'connection',
  sessions: 'connection',
  repositories: 'connection',
  servers: 'connection',
  currentServerId: 'connection',
  restorableSessions: 'connection',
  sessionEnded: 'connection',
  ownTmuxNotice: 'connection',

  targetCols: 'viewport',
  targetRows: 'viewport',
  viewportMeasured: 'viewport',
  reportedSize: 'viewport',
  sizeOwed: 'viewport',
  cellPx: 'viewport',
  cellPxClaimed: 'viewport',
  charWidth: 'viewport',
  charHeight: 'viewport',
  cellGap: 'viewport',
  gridFontSize: 'viewport',
  measuredCell: 'viewport',
  phoneLayout: 'viewport',
  phoneLandscape: 'viewport',
  containerWidth: 'viewport',
  containerHeight: 'viewport',
  panePadding: 'viewport',
  bodyWidth: 'viewport',

  totalWidth: 'layout',
  totalHeight: 'layout',
  panes: 'layout',
  windows: 'layout',
  activeWindowId: 'layout',
  activePaneId: 'layout',
  paneKeyOverrides: 'layout',
  drag: 'layout',
  resize: 'layout',
  resizeActive: 'layout',
  suppressLayoutTransition: 'layout',
  lastUpdateAnimated: 'layout',
  groupSwitchPaneIds: 'layout',
  lastUpdateQuiet: 'layout',
  enableAnimations: 'layout',

  askSelections: 'ask',
  askShown: 'ask',
  previewViews: 'previewViews',
  previewMethods: 'previewViews',
  previewsGone: 'previewViews',

  copyModeStates: 'copyMode',
  copyModeExitedAt: 'copyMode',

  paneGroups: 'groupsAndFloats',
  floatPanes: 'groupsAndFloats',

  keyboardOwner: 'keyboard',
  paneLines: 'keyboard',

  sidebars: 'sidebars',
  sidebarColsPreview: 'sidebars',
  dockSizeSent: 'sidebars',
  collapsedTabIds: 'sidebars',
  sidebarPeek: 'sidebars',

  tabOverviewOpen: 'tabOverview',
  tabOverviewSelected: 'tabOverview',
  renamingTab: 'tabOverview',

  phoneZoom: 'phone',
  phoneZoomAt: 'phone',
  phoneCollapsed: 'phone',
  phoneBottomView: 'phone',
  phoneDockView: 'phone',

  commandMode: 'commandUi',
  statusMessage: 'commandUi',
  prefixActive: 'commandUi',
  prefixRepeatOnly: 'commandUi',
  keyTable: 'commandUi',
  keysViewOpen: 'commandUi',
  pendingClose: 'commandUi',
  renamingPaneId: 'commandUi',

  activityOpen: 'activity',
  activityRows: 'activity',
  palette: 'palette',
  pendingGoTo: 'palette',

  notifications: 'notifications',

  themeName: 'uiPrefs',
  themeMode: 'uiPrefs',
  availableThemes: 'uiPrefs',
  profiles: 'uiPrefs',
  traceSettings: 'uiPrefs',
  baseFontSize: 'uiPrefs',
  terminalFontOffset: 'uiPrefs',
  animationsAllowed: 'uiPrefs',
  cursorBlink: 'uiPrefs',
  smoothCursor: 'uiPrefs',
  optionAsMeta: 'uiPrefs',
  sendAsk: 'uiPrefs',
  confirmClose: 'uiPrefs',
  notifyAllowed: 'uiPrefs',
  pushState: 'uiPrefs',
  processIcons: 'uiPrefs',
  transparency: 'uiPrefs',
  pinnedOptions: 'uiPrefs',
  uiLayout: 'uiPrefs',
  uiValues: 'uiPrefs',
  textItemValues: 'uiPrefs',
  tabOverviewCols: 'uiPrefs',
  gestureFlags: 'uiPrefs',
  nativeMenus: 'uiPrefs',
  sizePolicy: 'uiPrefs',
  themeRev: 'uiPrefs',

  plugins: 'plugins',
  pluginsRev: 'plugins',
  gesture: 'gestures',
} as const satisfies Record<keyof AppMachineContext, StateName>;

/**
 * A function, not a constant, so the saved preferences (`loadFontSizePref()`)
 * are read when a machine is made, not at module load: tests stub
 * localStorage in between.
 */
export function createInitialContext(): AppMachineContext {
  const split = loadPhoneSplitPref();
  return {
    connected: false,
    error: null,
    fatalError: null,
    log: [],
    // The session this page attaches to, from its first frame: a key typed
    // before the session's state arrives is sent there (`heldCommands`).
    sessionName: getSessionFromUrl(),
    activeWindowId: null,
    activePaneId: null,
    panes: [],
    windows: [],
    totalWidth: 0,
    totalHeight: 0,
    paneGroups: {},
    askSelections: {},
    askShown: {},
    previewViews: {},
    previewMethods: {},
    previewsGone: {},
    targetCols: DEFAULT_COLS,
    targetRows: DEFAULT_ROWS,
    viewportMeasured: false,
    reportedSize: null,
    sizeOwed: false,
    cellPx: '',
    cellPxClaimed: null,
    drag: null,
    resize: null,
    resizeActive: false,
    charWidth: DEFAULT_CHAR_WIDTH,
    charHeight: DEFAULT_CHAR_HEIGHT,
    cellGap: 0,
    gridFontSize: null,
    measuredCell: {
      charWidth: DEFAULT_CHAR_WIDTH,
      charHeight: DEFAULT_CHAR_HEIGHT,
      cellGap: 0,
      gridFontSize: null,
    },
    phoneLayout: false,
    phoneLandscape: false,
    serverHostname: null,
    containerWidth: 0,
    containerHeight: 0,
    panePadding: 0,
    bodyWidth: 0,
    sessions: [],
    repositories: [],
    servers: [],
    currentServerId: null,
    restorableSessions: [],
    sessionEnded: false,
    ownTmuxNotice: null,
    floatPanes: {},
    keyboardOwner: { kind: 'panes' },
    paneLines: {},
    sidebars: {
      left: { open: false, starting: false, startFailed: false },
      right: { open: false, starting: false, startFailed: false },
    },
    sidebarColsPreview: null,
    dockSizeSent: null,
    collapsedTabIds: [],
    sidebarPeek: null,
    tabOverviewOpen: false,
    tabOverviewSelected: 0,
    renamingTab: null,
    phoneZoom: split.zoom,
    phoneZoomAt: null,
    phoneCollapsed: split.collapsed,
    phoneBottomView: PHONE_TREE_VIEW,
    phoneDockView: null,
    enableAnimations: false,
    ...appearancePrefs(undefined),
    pushState: pushSupported() ? 'unknown' : 'unsupported',
    processIcons: {},
    pinnedOptions: [],
    uiLayout: EMPTY_UI_LAYOUT,
    uiValues: NO_UI_VALUES,
    textItemValues: {},
    sizePolicy: DEFAULT_SIZE_POLICY,
    gesture: null,
    keybindings: null,
    copyModeStates: {},
    copyModeExitedAt: {},
    suppressLayoutTransition: false,
    lastUpdateAnimated: false,
    paneKeyOverrides: {},
    groupSwitchPaneIds: [],
    lastUpdateQuiet: true,
    commandMode: null,
    statusMessage: null,
    notifications: [],
    themeName: loadThemePref().theme,
    themeMode: loadThemePref().mode,
    availableThemes: [],
    profiles: null,
    traceSettings: null,
    plugins: [],
    pluginsRev: '',
    themeRev: '',
    appFocused: true,
    heldCommands: [],
    heldOverflow: 0,
    prefixActive: false,
    prefixRepeatOnly: null,
    keyTable: null,
    keysViewOpen: false,
    activityOpen: false,
    activityRows: [],
    pendingClose: null,
    palette: null,
    pendingGoTo: null,
    renamingPaneId: null,
    baseFontSize: loadFontSizePref(),
    terminalFontOffset: loadTerminalFontOffsetPref(),
  };
}
