/**
 * The app machine. Its actors are stubs here; AppContext.tsx provides the
 * real ones, built over the app runtime.
 */

import { RECONNECT_NOTICE_DELAY_MS } from '../constants';
import {
  setup,
  sendTo,
  raise,
  type ActorRefFrom,
  fromCallback,
  type AnyActorRef,
  type EventObject,
} from 'xstate';
import type { AppMachineContext } from '../types/context';
import type { AllAppMachineEvents } from '../types/events';
import { createInitialContext } from './context';
import { uiPrefsState } from './states/uiPrefs';
import { uiPrefsActions } from './actions/uiPrefs';
import { pluginsState } from './states/plugins';
import { pluginsActions } from './actions/plugins';
import { paletteGlobalEvents } from './states/palette';
import { paletteActions } from './actions/palette';
import { commandUiState } from './states/commandUi';
import { commandUiActions } from './actions/commandUi';
import { notificationsState } from './states/notifications';
import { notificationsActions } from './actions/notifications';
import { copyModeState } from './states/copyMode';
import { activityState } from './states/activity';
import { activityActions } from './actions/activity';
import { copyModeActions } from './actions/copyMode';
import { groupsAndFloatsGlobalEvents, groupsAndFloatsIdleEvents } from './states/groupsAndFloats';
import { groupsAndFloatsActions } from './actions/groupsAndFloats';
import { sidebarsGlobalEvents, sidebarsIdleEvents } from './states/sidebars';
import { sidebarsActions } from './actions/sidebars';
import { sidebarPanelsActions } from './actions/sidebarPanels';
import { layoutGlobalEvents, layoutState } from './states/layout';
import { askGlobalEvents, askState } from './states/ask';
import { previewViewsState } from './states/previewViews';
import { tabOverviewGlobalEvents } from './states/tabOverview';
import { phoneGlobalEvents } from './states/phone';
import { gesturesGlobalEvents } from './states/gestures';
import { gesturesActions } from './actions/gestures';
import { tabOverviewActions } from './actions/tabOverview';
import { phoneActions } from './actions/phone';
import { layoutActions } from './actions/layout';
import { dispatchActions } from './dispatch';
import { askActions } from './actions/ask';
import { previewViewsActions } from './actions/previewViews';
import { connectionGlobalEvents } from './states/connection';
import { connectionActions } from './actions/connection';
import { viewportGlobalEvents } from './states/viewport';
import { viewportActions } from './actions/viewport';
import { layoutModelUpdateActions } from './actions/layout/modelUpdate';
import { applyFontSize } from '../../infra/fontSizeManager';

import { dragMachine } from '../drag/dragMachine';
import { resizeMachine } from '../resize/resizeMachine';
import type { TmuxStoreActorEvent } from '../actors/tmuxStoreActor';
import type { KeyboardActorInput } from '../actors/keyboardActor';
import type { TmuxActorEvent } from '../actors/tmuxActor';
import type { SizeActorEvent } from '../actors/sizeActor';
import type { LinkModifierActorEvent } from '../actors/linkModifierActor';
import type { JumpHintsActorEvent } from '../actors/jumpHintsActor';
import type { GestureActorEvent, GestureActorInput } from '../gestures/gestureActor';
import type { ServersActorEvent, ServersActorInput } from '../actors/serversActor';
import { keyboardGlobalEvents } from './states/keyboard';
import { keyboardActions } from './actions/keyboard';
import { contextView } from '../contextView';
import { sameKeyboardSurface, selectKeyContext } from '../selectors/keyboard';
import { selectTreeVisible } from '../selectors/panesAndSidebars';

/** A server state goes to the store, which reconciles its ops against it. */
const relayState = { actions: 'relayState' } as const;

/** The one command path, open while the machine has a stream or is getting it back. */
const commandEntry = {
  SEND_TMUX_COMMAND: { actions: 'dispatch_command' },
  DISPATCH_OP: { actions: ['keyboard_noteInput', 'dispatch_op'] },
  CONFIRM_CLOSE: { actions: 'dispatch_confirmedClose' },
  CLOSE_GUARDS_ANSWERED: { actions: 'dispatch_guardsAnswered' },
} as const;

/**
 * What a user does to the panes on screen. Taken while connected and while
 * reconnecting alike: the panes stay up through an outage, and what is done
 * to them goes on to the transport, which holds it until the stream is back
 * (Q5). `lifecyclePolicy.test.ts` fails when a state drops one unexplained.
 */
const paneInput = {
  ...copyModeState.on,
  ...activityState.on,
  ...groupsAndFloatsIdleEvents,
  ...sidebarsIdleEvents,
  ...layoutState.on,
  ...askState.on,
  ...previewViewsState.on,
  ...commandEntry,
} as const;

export const appMachine = setup({
  types: {
    context: {} as AppMachineContext,
    events: {} as AllAppMachineEvents,
  },
  actors: {
    tmuxActor: fromCallback<TmuxActorEvent, { parent: AnyActorRef }>(() => () => {}),
    tmuxStoreActor: fromCallback<TmuxStoreActorEvent, { parent: AnyActorRef }>(() => () => {}),
    keyboardActor: fromCallback<EventObject, KeyboardActorInput>(() => () => {}),
    sizeActor: fromCallback<SizeActorEvent, { parent: AnyActorRef }>(() => () => {}),
    linkModifierActor: fromCallback<LinkModifierActorEvent>(() => () => {}),
    jumpHintsActor: fromCallback<JumpHintsActorEvent>(() => () => {}),
    gestureActor: fromCallback<GestureActorEvent, GestureActorInput>(() => () => {}),
    serversActor: fromCallback<ServersActorEvent, ServersActorInput>(() => () => {}),
    dragMachine,
    resizeMachine,
  },
  actions: {
    ...uiPrefsActions,
    ...pluginsActions,
    ...paletteActions,
    ...commandUiActions,
    ...notificationsActions,
    ...copyModeActions,
    ...activityActions,
    ...groupsAndFloatsActions,
    ...keyboardActions,
    ...sidebarsActions,
    ...sidebarPanelsActions,
    ...tabOverviewActions,
    ...phoneActions,
    ...gesturesActions,
    ...layoutActions,
    ...dispatchActions,
    ...askActions,
    ...previewViewsActions,
    ...connectionActions,
    ...viewportActions,
    ...layoutModelUpdateActions,
    relayState: sendTo('tmuxStore', ({ event }) => ({
      type: 'RECONCILE_SERVER' as const,
      state: (event as Extract<AllAppMachineEvents, { type: 'TMUX_STATE_UPDATE' }>).state,
    })),
  },
}).createMachine({
  id: 'app',
  initial: 'connecting',
  // Made per actor: the prefs and the page's session are read when the app starts.
  context: () => createInitialContext(),
  entry: [({ context }) => applyFontSize(context.baseFontSize, context.terminalFontOffset)],
  invoke: [
    {
      id: 'tmux',
      src: 'tmuxActor',
      input: ({ self }) => ({ parent: self }),
    },
    {
      id: 'tmuxStore',
      src: 'tmuxStoreActor',
      input: ({ self }) => ({ parent: self }),
    },
    {
      id: 'keyboard',
      src: 'keyboardActor',
      input: ({ self }) => ({
        parent: self,
        keys: contextView(self, selectKeyContext, sameKeyboardSurface),
      }),
    },
    {
      id: 'size',
      src: 'sizeActor',
      input: ({ self }) => ({ parent: self }),
    },
    {
      id: 'linkModifier',
      src: 'linkModifierActor',
    },
    {
      id: 'jumpHints',
      src: 'jumpHintsActor',
    },
    {
      id: 'gestures',
      src: 'gestureActor',
      input: ({ self }) => ({
        parent: self,
        flags: contextView(self, (context) => context.gestureFlags),
      }),
    },
    {
      id: 'servers',
      src: 'serversActor',
      input: ({ self }) => ({ parent: self, treeVisible: contextView(self, selectTreeVisible) }),
    },
    {
      id: 'dragLogic',
      src: 'dragMachine',
    },
    {
      id: 'resizeLogic',
      src: 'resizeMachine',
    },
  ],
  on: {
    ...uiPrefsState.on,
    ...pluginsState.on,
    ...commandUiState.on,
    ...notificationsState.on,
    ...groupsAndFloatsGlobalEvents,
    ...keyboardGlobalEvents,
    ...layoutGlobalEvents,
    ...sidebarsGlobalEvents,
    ...tabOverviewGlobalEvents,
    ...paletteGlobalEvents,
    ...phoneGlobalEvents,
    ...gesturesGlobalEvents,
    ...connectionGlobalEvents,
    ...viewportGlobalEvents,
    ...askGlobalEvents,

    TMUX_FATAL: { target: '.disconnected', actions: 'connection_fatal' },
    TMUX_RECONNECTING: { target: '.reconnecting', actions: 'connection_reconnecting' },
    TMUX_DETACHED: { target: '.detached', actions: 'connection_lost' },
  },
  states: {
    connecting: {
      on: {
        TMUX_CONNECTED: {
          target: 'idle',
          actions: 'connection_onConnected',
        },
        TMUX_ERROR: { actions: 'connection_error' },
        // Held until connected, then replayed in order (`heldCommands`).
        SEND_TMUX_COMMAND: { actions: 'connection_holdCommand' },
        DISPATCH_OP: { actions: 'connection_holdCommand' },
        // The global handler's work, and the size reported at once.
        SET_TARGET_SIZE: { actions: ['viewport_setTargetSize', 'viewport_reportWhileConnecting'] },
      },
    },

    idle: {
      on: {
        ...paneInput,
        TMUX_STATE_UPDATE: relayState,
        TMUX_MODEL_UPDATE: {
          actions: [
            'layout_modelUpdate',
            'ask_armNew',
            'keyboard_markPrompts',
            'palette_land',
            'viewport_announceCellSize',
          ],
        },
        TMUX_ERROR: {
          actions: [
            raise(({ event }) => ({ type: 'NOTIFY' as const, text: event.error })),
            sendTo('tmuxStore', ({ event }) => ({
              type: 'TMUX_REFUSED' as const,
              notice: event.error,
            })),
          ],
        },
      },
    },

    // The channel dropped after a frame was shown. `quiet` for the first
    // RECONNECT_NOTICE_DELAY_MS, so a drop that heals at once is never seen;
    // then `noticed`, which the snackbar's ReconnectNotice renders. The panes
    // stay mounted and usable throughout: no overlay, no blur.
    reconnecting: {
      // The first connection failed: nothing held is ever sent.
      entry: 'connection_dropHeld',
      initial: 'quiet',
      states: {
        quiet: { after: { [RECONNECT_NOTICE_DELAY_MS]: 'noticed' } },
        noticed: {},
      },
      on: {
        // The adapter reports every failed attempt as a drop of its own. While
        // already reconnecting it is the same outage: the delay keeps counting
        // from the first drop and a shown notice stays shown.
        TMUX_RECONNECTING: {},
        TMUX_RECONNECTED: {
          target: 'idle',
          actions: 'connection_onReconnected',
        },
        ...paneInput,
        TMUX_STATE_UPDATE: relayState,
        TMUX_MODEL_UPDATE: {
          actions: ['layout_reconnectingModelUpdate', 'ask_armNew'],
        },
      },
    },

    detached: {
      // The first connection failed: nothing held is ever sent.
      entry: 'connection_dropHeld',
      on: {
        TMUX_CONNECTED: { target: 'idle', actions: 'connection_onConnected' },
        TMUX_RECONNECTED: { target: 'idle', actions: 'connection_onReconnected' },
        TMUX_STATE_UPDATE: relayState,
        TMUX_RECONNECTING: { target: 'reconnecting' },
        NEW_SESSION: { actions: 'connection_newSessionDetached' },
      },
    },

    disconnected: {
      // The first connection failed: nothing held is ever sent.
      entry: 'connection_dropHeld',
      on: {
        TMUX_RECONNECTING: { target: 'reconnecting' },
        TMUX_CONNECTED: { target: 'idle', actions: 'connection_onConnected' },
      },
    },
  },
});

export type AppMachineActor = ActorRefFrom<typeof appMachine>;
